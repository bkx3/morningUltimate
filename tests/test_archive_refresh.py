"""Refresh safety and source-model tests; all weather responses are local fixtures."""
import json
import shutil
import sys
import tempfile
import unittest
from copy import deepcopy
from datetime import datetime
from pathlib import Path
from urllib.parse import urlencode

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts/archive'))
import export_site
import refresh

NOW = datetime.fromisoformat('2026-12-14T21:00:00+00:00')
FINAL_DAYS = {'2026-12-02', '2026-12-04', '2026-12-07'}


def weather_fixture(parameters, era_days=FINAL_DAYS, missing_ifs=False):
    days = ['2026-12-02', '2026-12-04', '2026-12-07', '2026-12-09', '2026-12-11', '2026-12-14']
    days = [day for day in days if parameters['start_date'] <= day <= parameters['end_date']]
    hours = [(day, moment.strftime('%Y-%m-%dT%H:%M')) for day in days for moment in refresh.game_window(day)]
    hourly = {'time': [hour for _, hour in hours]}
    units = {'time': 'iso8601'}
    for model in refresh.MODELS:
        for n, (variable, unit) in enumerate(zip(refresh.VARIABLES, refresh.UNITS, strict=True)):
            key = variable + '_' + model
            units[key] = unit
            hourly[key] = [None if (model == 'era5' and day not in era_days) or
                          (model == 'ecmwf_ifs' and missing_ifs) else
                          [40.5 + i % 2 + (0 if model == 'era5' else 1), 3 + i % 2, 0.2, 50, 9 + i % 2][n]
                          for i, (day, _) in enumerate(hours)]
    payload = {'utc_offset_seconds': 0, 'timezone': 'GMT', 'hourly': hourly, 'hourly_units': units}
    receipt = {'endpoint': refresh.ENDPOINT, 'url': refresh.ENDPOINT + '?' + urlencode(parameters),
               'parameters': parameters, 'retrievedAt': NOW.isoformat(),
               'sha256': refresh.digest(refresh.encoded(payload)),
               'sourceMetadata': {k: v for k, v in payload.items() if k != 'hourly'}}
    return payload, receipt


class ArchiveRefreshTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.provenance = json.loads((ROOT / 'data/archive/provenance.json').read_text())
        cls.exceptions = json.loads((ROOT / 'data/archive/schedule-exceptions.json').read_text())
        cls.schedule = json.loads((ROOT / 'data/game-schedule.json').read_text())
        cls.baseline = export_site.export([ROOT / path for path in cls.provenance['weatherSources']], cls.exceptions)

    def temporary_root(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        root = Path(temporary.name)
        for relative in refresh.guard_paths(self.provenance):
            if relative == refresh.STATE_PATH:
                continue
            target = root / relative
            target.parent.mkdir(parents=True, exist_ok=True)
            if relative in refresh.SITE_PATHS:
                target.write_bytes(refresh.encoded(self.baseline))
            else:
                shutil.copyfile(ROOT / relative, target)
        return root

    def test_completion_boundary_uses_pacific_time(self):
        before, _ = refresh.refresh_targets(self.baseline, {}, self.schedule, self.exceptions,
                                            datetime.fromisoformat('2026-12-14T15:59:59+00:00'))
        after, _ = refresh.refresh_targets(self.baseline, {}, self.schedule, self.exceptions,
                                           datetime.fromisoformat('2026-12-14T16:00:00+00:00'))
        self.assertNotIn('2026-12-14', before)
        self.assertIn('2026-12-14', after)
        self.assertNotIn('2026-12-16', after)

    def test_sampling_window_tracks_dst(self):
        self.assertEqual(refresh.game_window('2026-03-06')[0].hour, 15)
        self.assertEqual(refresh.game_window('2026-03-09')[0].hour, 14)
        self.assertEqual(refresh.game_window('2026-11-02')[0].hour, 15)

    def test_sunrise_and_daylight_match_recovered_values(self):
        days = {'1999-06-02', '2001-12-07', '2026-03-09', '2026-11-26', '2026-12-04'}
        for row in self.baseline:
            if row[0] in days:
                with self.subTest(day=row[0]):
                    self.assertEqual(refresh.daylight(row[0]), (row[10], row[5]))

    def test_schedule_exceptions_and_extra_evidence(self):
        schedule = deepcopy(self.schedule)
        schedule['exceptions'].update({'2026-12-07': {'canceled': True},
                                       '2026-12-09': {'start': '08:00', 'end': '09:00'},
                                       '2026-12-11': {'location': 'Greer Park'},
                                       '2026-12-10': {'title': 'Extra game'}})
        targets, manual = refresh.refresh_targets(self.baseline, {}, schedule, self.exceptions, NOW)
        self.assertNotIn('2026-12-07', targets)
        self.assertNotIn('2026-12-09', targets)
        self.assertNotIn('2026-12-11', targets)
        self.assertEqual(targets['2026-12-10'], 'announced')
        self.assertEqual({item['date'] for item in manual}, {'2026-12-09', '2026-12-11'})
        self.assertEqual(refresh.eligibility('2023-12-25', schedule, self.exceptions)[1], 'canceled')
        self.assertEqual(refresh.eligibility('2020-05-01', schedule, self.exceptions)[1], 'pause')

    def test_global_schedule_change_fails_closed(self):
        state = refresh.empty_state(self.baseline)
        for key, value in [('weekdays', [1, 3]), ('location', 'Greer Park'), ('start', '08:00')]:
            schedule = {**self.schedule, key: value}
            with self.subTest(key=key), self.assertRaisesRegex(ValueError, 'archive migration'):
                refresh.merge_refresh(self.baseline, state, schedule, self.exceptions)

    def test_complete_era5_preferred_and_ifs_flagged(self):
        params = refresh.request_parameters('2026-12-02', '2026-12-14')
        payload, receipt = weather_fixture(params)
        records, pending = refresh.weather_records(payload, {'2026-12-02': 'assumed_played',
                                                             '2026-12-14': 'assumed_played'}, receipt)
        self.assertFalse(pending)
        self.assertEqual(records['2026-12-02']['model'], 'era5')
        self.assertEqual(len(refresh.row_from_record(records['2026-12-02'])), 11)
        self.assertEqual(refresh.row_from_record(records['2026-12-14'])[11], 1)

    def test_incomplete_era5_falls_back_and_missing_weather_stays_pending(self):
        params = refresh.request_parameters('2026-12-02', '2026-12-02')
        payload, receipt = weather_fixture(params)
        payload['hourly']['wind_gusts_10m_era5'][1] = None
        records, _ = refresh.weather_records(payload, {'2026-12-02': 'assumed_played'}, receipt)
        self.assertEqual(records['2026-12-02']['model'], 'ecmwf_ifs')
        payload['hourly']['precipitation_ecmwf_ifs'][1] = None
        records, pending = refresh.weather_records(payload, {'2026-12-02': 'assumed_played'}, receipt)
        self.assertFalse(records)
        self.assertEqual(pending, ['2026-12-02'])

    def test_wrong_units_and_unfinished_game_rejected(self):
        payload, receipt = weather_fixture(refresh.request_parameters('2026-12-14', '2026-12-14'))
        receipt['retrievedAt'] = '2026-12-14T15:59:59+00:00'
        with self.assertRaisesRegex(ValueError, 'unfinished game'):
            refresh.weather_records(payload, {'2026-12-14': 'assumed_played'}, receipt)
        payload['hourly_units']['temperature_2m_era5'] = '°C'
        with self.assertRaisesRegex(ValueError, 'units'):
            refresh.weather_records(payload, {'2026-12-14': 'assumed_played'}, receipt)

    def test_cannot_overwrite_finalized_baseline(self):
        payload, receipt = weather_fixture(refresh.request_parameters('2026-12-02', '2026-12-02'))
        records, _ = refresh.weather_records(payload, {'2026-12-02': 'assumed_played'}, receipt)
        record = records['2026-12-02']
        record['date'] = '2026-11-30'
        for sample, moment in zip(record['samples'], refresh.game_window(record['date']), strict=True):
            sample['time'] = moment.isoformat()
        receipt['parameters']['start_date'] = '2026-11-30'
        state, _ = refresh.update_state(self.baseline, None, {'2026-11-30': record}, receipt)
        with self.assertRaisesRegex(ValueError, 'finalized historical'):
            refresh.merge_refresh(self.baseline, state, self.schedule, self.exceptions)

    def test_prepare_apply_upgrade_backfill_and_idempotence(self):
        root = self.temporary_root()
        before = {item['path']: (root / item['path']).read_bytes() for item in self.provenance['sourceFiles']}
        candidate = root / 'candidate'
        summary = refresh.prepare(candidate, now=NOW, request=weather_fixture, root=root)
        self.assertEqual(summary['added'], ['2026-12-07', '2026-12-09', '2026-12-11', '2026-12-14'])
        self.assertEqual(summary['revised'], ['2026-12-02', '2026-12-04'])
        self.assertEqual(summary['provisional'], ['2026-12-09', '2026-12-11', '2026-12-14'])
        self.assertEqual(json.loads((root / refresh.SITE_PATHS[0]).read_text()), self.baseline)
        applied = refresh.apply(candidate, root=root)
        self.assertEqual(len(applied['changedFiles']), 5)
        arrays = [json.loads((root / path).read_text()) for path in refresh.SITE_PATHS]
        self.assertTrue(all(rows == arrays[0] for rows in arrays))
        self.assertEqual(len(arrays[0]), 4242)
        self.assertEqual(arrays[0][-1][0], '2026-12-14')
        for path, body in before.items():
            self.assertEqual((root / path).read_bytes(), body)
        second = root / 'second'
        refresh.prepare(second, now=NOW, request=weather_fixture, root=root)
        self.assertFalse(refresh.apply(second, root=root)['changedFiles'])

    def test_source_outage_leaves_existing_files_untouched(self):
        root = self.temporary_root()
        before = refresh.input_hashes(self.provenance, root)
        def outage(_):
            raise OSError('Source unavailable')
        with self.assertRaisesRegex(OSError, 'Source unavailable'):
            refresh.prepare(root / 'candidate', now=NOW, request=outage, root=root)
        self.assertEqual(refresh.input_hashes(self.provenance, root), before)
        self.assertFalse((root / 'candidate').exists())

    def test_incomplete_source_keeps_last_valid_provisional_rows(self):
        root = self.temporary_root()
        refresh.prepare(root / 'candidate', now=NOW, request=weather_fixture, root=root)
        refresh.apply(root / 'candidate', root=root)
        summary = refresh.prepare(root / 'pending', now=NOW,
                                  request=lambda p: weather_fixture(p, era_days=set(), missing_ifs=True), root=root)
        self.assertEqual(summary['pendingWeather'], ['2026-12-09', '2026-12-11', '2026-12-14'])
        self.assertFalse(refresh.apply(root / 'pending', root=root)['changedFiles'])

    def test_drifted_mirror_is_not_overwritten(self):
        root = self.temporary_root()
        target = root / refresh.SITE_PATHS[1]
        rows = deepcopy(self.baseline)
        rows[-1][8] += 1
        target.write_bytes(refresh.encoded(rows))
        with self.assertRaisesRegex(ValueError, 'reconcile the existing archive'):
            refresh.prepare(root / 'candidate', now=NOW, request=weather_fixture, root=root)
        self.assertEqual(json.loads(target.read_text()), rows)

    def test_stale_and_modified_candidates_are_rejected(self):
        root = self.temporary_root()
        refresh.prepare(root / 'candidate', now=NOW, request=weather_fixture, root=root)
        schedule = root / 'data/game-schedule.json'
        schedule.write_text(schedule.read_text() + '\n')
        with self.assertRaisesRegex(ValueError, 'stale'):
            refresh.apply(root / 'candidate', root=root)
        self.assertEqual(json.loads((root / refresh.SITE_PATHS[0]).read_text()), self.baseline)
        second = root / 'second'
        refresh.prepare(second, now=NOW, request=weather_fixture, root=root)
        data = second / 'games.json'
        data.write_text(data.read_text() + '\n')
        with self.assertRaisesRegex(ValueError, 'changed after preparation'):
            refresh.apply(second, root=root)


if __name__ == '__main__':
    unittest.main()
