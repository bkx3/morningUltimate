#!/usr/bin/env python3
"""Prepare or apply a reviewed, incremental refresh of completed Almanac games."""
import argparse
import hashlib
import json
import math
import os
import statistics
from copy import deepcopy
from datetime import date, datetime, time, timedelta, timezone
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / 'data/archive'
STATE_PATH = 'data/archive/refresh-state.json'
SITE_PATHS = ('almanac/games.json', 'test/almanac/games.json',
              'hall-of-fame/games.json', 'test/hall-of-fame/games.json')
LOCAL = ZoneInfo('America/Los_Angeles')
UTC = timezone.utc
LAT, LON = 37.4229218, -122.1435578
LOCATION = 'Mayfield Soccer Complex, El Camino Real and Page Mill Road, Palo Alto, CA'
REGULAR_SCHEDULE = {'firstDate': '2026-11-23', 'weekdays': [1, 3, 5],
                    'start': '07:00', 'end': '08:00', 'location': LOCATION,
                    'coordinates': [37.423093, -122.143545]}
ENDPOINT = 'https://archive-api.open-meteo.com/v1/archive'
VARIABLES = ('temperature_2m', 'wind_speed_10m', 'precipitation',
             'shortwave_radiation', 'wind_gusts_10m')
UNITS = ('°F', 'mp/h', 'mm', 'W/m²', 'mp/h')
MODELS = ('era5', 'ecmwf_ifs')


def encoded(value):
    return (json.dumps(value, separators=(',', ':'), allow_nan=False) + '\n').encode()


def digest(body):
    return hashlib.sha256(body).hexdigest()


def timestamp(value):
    result = datetime.fromisoformat(value.replace('Z', '+00:00'))
    if result.tzinfo is None:
        raise ValueError('Timestamp must include a UTC offset')
    return result.astimezone(UTC)


def game_window(day):
    start = datetime.combine(date.fromisoformat(day), time(7), LOCAL).astimezone(UTC)
    return start, start + timedelta(hours=1)


def solar(moment):
    # Identical NOAA-style calculation to the recovered archive builder.
    j = moment.timestamp() / 86400 + 2440587.5
    c = (j - 2451545) / 36525
    longitude = (280.46646 + c * (36000.76983 + c * .0003032)) % 360
    mean = math.radians(357.52911 + c * (35999.05029 - .0001537 * c))
    eccentricity = .016708634 - c * (.000042037 + .0000001267 * c)
    true = (longitude + math.sin(mean) * (1.914602 - c * (.004817 + .000014 * c))
            + math.sin(2 * mean) * (.019993 - .000101 * c) + math.sin(3 * mean) * .000289)
    omega = math.radians(125.04 - 1934.136 * c)
    apparent = math.radians(true - .00569 - .00478 * math.sin(omega))
    obliquity = math.radians(23 + (26 + (21.448 - c * (46.815 + c * (.00059 - c * .001813))) / 60) / 60
                            + .00256 * math.cos(omega))
    declination = math.asin(math.sin(obliquity) * math.sin(apparent))
    y, lr = math.tan(obliquity / 2) ** 2, math.radians(longitude)
    equation = 4 * math.degrees(y * math.sin(2 * lr) - 2 * eccentricity * math.sin(mean)
                               + 4 * eccentricity * y * math.sin(mean) * math.cos(2 * lr)
                               - .5 * y * y * math.sin(4 * lr)
                               - 1.25 * eccentricity * eccentricity * math.sin(2 * mean))
    solar_minutes = ((moment.timestamp() % 86400) / 60 + equation + 4 * LON) % 1440
    hour_angle, latitude = math.radians(solar_minutes / 4 - 180), math.radians(LAT)
    return math.degrees(math.asin(math.sin(latitude) * math.sin(declination)
                                 + math.cos(latitude) * math.cos(declination) * math.cos(hour_angle)))


def daylight(day):
    start, end = game_window(day)
    lo = datetime.combine(date.fromisoformat(day), time(4), LOCAL).astimezone(UTC)
    hi = lo + timedelta(hours=5)
    for _ in range(20):
        mid = lo + (hi - lo) / 2
        if solar(mid) < -.833:
            lo = mid
        else:
            hi = mid
    minutes = round(max(0, min(60, (end - max(hi, start)).total_seconds() / 60)), 2)
    return hi.astimezone(LOCAL).strftime('%H:%M:%S'), minutes


def eligibility(day, schedule, exceptions):
    """Return (evidence, exclusion); historical frozen rows bypass this function."""
    if day in {item['date'] for item in exceptions['cancellations']}:
        return None, 'canceled'
    if any(p['start'] <= day <= p['end'] for p in exceptions['pauses']):
        return None, 'pause'
    if day in {item['date'] for item in exceptions['outOfWindow']}:
        return None, 'different game time; manual review required'
    extra = schedule.get('exceptions', {}).get(day)
    regular = date.fromisoformat(day).isoweekday() % 7 in schedule['weekdays']
    if day < schedule['firstDate'] or (not regular and extra is None):
        return None, 'not scheduled'
    game = {**schedule, **(extra or {})}
    if game.get('canceled'):
        return None, 'canceled'
    if game['start'] != '07:00' or game['end'] != '08:00':
        return None, 'different game time; manual review required'
    coords = game.get('coordinates', [])
    if (game['location'] != LOCATION or len(coords) != 2
            or abs(coords[0] - LAT) > .001 or abs(coords[1] - LON) > .001):
        return None, 'different field; manual review required'
    evidence = next((x['status'] for x in exceptions['extraGames'] if x['date'] == day), None)
    return evidence or ('assumed_played' if regular else 'announced'), None


def validate_schedule(schedule):
    for key, expected in REGULAR_SCHEDULE.items():
        if schedule.get(key) != expected:
            raise ValueError(f'Regular schedule {key} changed; review the archive migration before refreshing')


def row_from_record(record):
    day, model, samples = record['date'], record['model'], record['samples']
    if model not in MODELS or len(samples) != 2:
        raise ValueError(f'Invalid model or samples for {day}')
    for sample, expected_time in zip(samples, game_window(day), strict=True):
        if timestamp(sample['time']) != expected_time:
            raise ValueError(f'Unexpected sampling time for {day}')
        values = sample['values']
        if len(values) != len(VARIABLES) or any(type(v) not in (float, int) or not math.isfinite(v) for v in values):
            raise ValueError(f'Incomplete weather sample for {day}')
        if any(value < 0 for value in values[1:]):
            raise ValueError(f'Negative wind, precipitation, radiation or gust for {day}')
    a, b = (sample['values'] for sample in samples)
    sunrise, minutes = daylight(day)
    return [day, min(a[0], b[0]), max(a[0], b[0]),
            round(statistics.mean([a[1], b[1]]), 3), round(max(a[4], b[4]), 3),
            minutes, b[2], b[3], a[0], b[0], sunrise] + ([1] if model == 'ecmwf_ifs' else [])


def empty_state(baseline):
    return {'schemaVersion': 1, 'timezone': str(LOCAL),
            'weatherReference': {'latitude': LAT, 'longitude': LON},
            'baseline': {'sha256': digest(encoded(baseline)), 'rowCount': len(baseline),
                         'firstDate': baseline[0][0], 'lastDate': baseline[-1][0]},
            'sampleVariables': list(VARIABLES), 'sampleUnits': list(UNITS),
            'records': [], 'receipts': {}}


def merge_refresh(baseline, state, schedule, exceptions):
    """Reproduce the append-only source overlay, allowing only provisional upgrades."""
    if not state:
        return baseline
    validate_schedule(schedule)
    expected = empty_state(baseline)
    for key in ('schemaVersion', 'timezone', 'weatherReference', 'baseline', 'sampleVariables', 'sampleUnits'):
        if state.get(key) != expected[key]:
            raise ValueError(f'Refresh state has an unexpected {key}; review provenance')
    games = {row[0]: row for row in baseline}
    baseline_last = baseline[-1][0]
    seen = set()
    for record in state['records']:
        day = record['date']
        if day in seen:
            raise ValueError(f'Duplicate incremental date: {day}')
        seen.add(day)
        if record['gameStatus'] not in ('assumed_played', 'announced', 'confirmed_played'):
            raise ValueError(f'Unexpected play evidence for {day}')
        receipt = state['receipts'][record['receipt']]
        params = receipt['parameters']
        if (receipt['sha256'] != record['receipt'] or receipt['endpoint'] != ENDPOINT
                or params['models'] != ','.join(MODELS)
                or params['latitude'] != LAT or params['longitude'] != LON
                or params['timezone'] != 'UTC' or params['temperature_unit'] != 'fahrenheit'
                or params['wind_speed_unit'] != 'mph' or params['hourly'] != ','.join(VARIABLES)
                or not params['start_date'] <= day <= params['end_date']):
            raise ValueError(f'Unexpected source request for {day}')
        if game_window(day)[1] > timestamp(receipt['retrievedAt']):
            raise ValueError(f'Weather is from a game not completed when retrieved: {day}')
        row = row_from_record(record)
        if day <= baseline_last:
            old = games.get(day)
            if not old or len(old) < 12 or not old[11]:
                raise ValueError(f'Cannot overwrite finalized historical weather: {day}')
        else:
            evidence, reason = eligibility(day, schedule, exceptions)
            if reason:
                continue
            if record['gameStatus'] != evidence:
                raise ValueError(f'Unexpected schedule evidence for {day}')
        games[day] = row
    return [games[day] for day in sorted(games)]


def refresh_targets(baseline, state, schedule, exceptions, now):
    current = merge_refresh(baseline, state, schedule, exceptions)
    existing = {row[0]: row for row in current}
    extra_status = {item['date']: item['status'] for item in exceptions['extraGames']}
    targets = {row[0]: extra_status.get(row[0], 'assumed_played')
               for row in current if len(row) > 11 and row[11]}
    targets.update({record['date']: record['gameStatus'] for record in state.get('records', [])
                    if record['date'] in targets})
    manual = []
    day, end = date.fromisoformat(baseline[-1][0]) + timedelta(days=1), now.astimezone(LOCAL).date()
    while day <= end:
        key = day.isoformat()
        evidence, reason = eligibility(key, schedule, exceptions)
        if game_window(key)[1] <= now:
            if reason and 'manual review' in reason:
                manual.append({'date': key, 'reason': reason})
            elif evidence and key not in existing:
                targets[key] = evidence
        day += timedelta(days=1)
    return dict(sorted(targets.items())), manual


def request_parameters(first, last):
    return {'latitude': LAT, 'longitude': LON, 'start_date': first, 'end_date': last,
            'hourly': ','.join(VARIABLES), 'models': ','.join(MODELS),
            'temperature_unit': 'fahrenheit', 'wind_speed_unit': 'mph', 'timezone': 'UTC'}


def fetch_weather(parameters):
    url = ENDPOINT + '?' + urlencode(parameters)
    request = Request(url, headers={'User-Agent': 'MorningUltimate-Almanac/1.0'})
    with urlopen(request, timeout=30) as response:
        body = response.read()
    result = json.loads(body)
    return result, {'endpoint': ENDPOINT, 'url': url, 'parameters': parameters,
                    'retrievedAt': datetime.now(UTC).isoformat(), 'sha256': digest(body),
                    'sourceMetadata': {k: v for k, v in result.items() if k != 'hourly'}}


def weather_records(payload, targets, receipt):
    if payload.get('utc_offset_seconds') != 0 or payload.get('timezone') not in ('UTC', 'GMT'):
        raise ValueError('Historical weather must use UTC')
    hourly, units = payload['hourly'], payload['hourly_units']
    times = hourly['time']
    if len(set(times)) != len(times) or times != sorted(times):
        raise ValueError('Weather timestamps must be unique and chronological')
    index = {value: n for n, value in enumerate(times)}
    for model in MODELS:
        for variable, unit in zip(VARIABLES, UNITS, strict=True):
            key = variable + '_' + model
            if units.get(key) != unit or len(hourly[key]) != len(times):
                raise ValueError(f'Unexpected units or array length: {key}')
    records, pending = {}, []
    for day, evidence in targets.items():
        pair = [moment.strftime('%Y-%m-%dT%H:%M') for moment in game_window(day)]
        if any(hour not in index for hour in pair):
            pending.append(day)
            continue
        for model in MODELS:
            samples = [{'time': hour + ':00+00:00',
                        'values': [hourly[variable + '_' + model][index[hour]] for variable in VARIABLES]}
                       for hour in pair]
            if any(value is None for sample in samples for value in sample['values']):
                continue
            record = {'date': day, 'model': model, 'gameStatus': evidence,
                      'samples': samples, 'receipt': receipt['sha256']}
            row_from_record(record)
            if game_window(day)[1] > timestamp(receipt['retrievedAt']):
                raise ValueError(f'Refusing weather from an unfinished game: {day}')
            records[day] = record
            break
        else:
            pending.append(day)
    return records, pending


def update_state(baseline, state, fetched, receipt):
    updated = deepcopy(state or empty_state(baseline))
    records = {record['date']: record for record in updated['records']}
    changed = []
    for day, record in fetched.items():
        old = records.get(day)
        if old and old['model'] == 'era5':
            continue
        if old and all(old[key] == record[key] for key in ('model', 'samples', 'gameStatus')):
            continue
        records[day] = record
        changed.append(day)
    if changed:
        updated['records'] = [records[day] for day in sorted(records)]
        updated['receipts'][receipt['sha256']] = receipt
        used = {record['receipt'] for record in records.values()}
        updated['receipts'] = {key: value for key, value in updated['receipts'].items() if key in used}
        updated['updatedAt'] = receipt['retrievedAt']
    return updated, changed


def load_inputs(root=ROOT):
    from export_site import export
    provenance = json.loads((root / 'data/archive/provenance.json').read_text())
    exceptions = json.loads((root / 'data/archive/schedule-exceptions.json').read_text())
    schedule = json.loads((root / 'data/game-schedule.json').read_text())
    validate_schedule(schedule)
    for item in provenance['sourceFiles']:
        if digest((root / item['path']).read_bytes()) != item['sha256']:
            raise ValueError(f'Original source hash changed: {item["path"]}')
    baseline = export([root / path for path in provenance['weatherSources']], exceptions)
    state = json.loads((root / STATE_PATH).read_text()) if (root / STATE_PATH).exists() else None
    return baseline, state, schedule, exceptions, provenance


def guard_paths(provenance):
    return sorted(set(SITE_PATHS + (STATE_PATH, 'data/game-schedule.json',
                                   'data/archive/schedule-exceptions.json', 'data/archive/provenance.json',
                                   'scripts/archive/refresh.py', 'scripts/archive/export_site.py')
                      + tuple(item['path'] for item in provenance['sourceFiles'])))


def input_hashes(provenance, root=ROOT):
    return {path: digest((root / path).read_bytes()) if (root / path).exists() else None
            for path in guard_paths(provenance)}


def prepare(directory, now=None, request=fetch_weather, root=ROOT):
    now = now or datetime.now(UTC)
    if now.tzinfo is None:
        raise ValueError('Refresh time must include a timezone')
    if directory.exists():
        raise ValueError('Candidate directory already exists; use a new path')
    baseline, state, schedule, exceptions, provenance = load_inputs(root)
    before_hashes = input_hashes(provenance, root)
    current = merge_refresh(baseline, state, schedule, exceptions)
    for path in SITE_PATHS:
        if json.loads((root / path).read_text()) != current:
            raise ValueError(f'{path} differs from reproducible sources; reconcile the existing archive before refreshing')
    targets, manual = refresh_targets(baseline, state or {}, schedule, exceptions, now)
    pending, changed = [], []
    if targets:
        parameters = request_parameters(min(targets), max(targets))
        payload, receipt = request(parameters)
        fetched, pending = weather_records(payload, targets, receipt)
        state, changed = update_state(baseline, state, fetched, receipt)
    else:
        state = state or empty_state(baseline)
    rows = merge_refresh(baseline, state, schedule, exceptions)
    if before_hashes != input_hashes(provenance, root):
        raise ValueError('Inputs changed during refresh; rebuild on the latest files')
    old = {row[0]: row for row in current}
    summary = {'games': len(rows), 'through': rows[-1][0],
               'added': [row[0] for row in rows if row[0] not in old],
               'revised': [row[0] for row in rows if row[0] in old and row != old[row[0]]],
               'provisional': [row[0] for row in rows if len(row) > 11 and row[11]],
               'pendingWeather': pending, 'manualReview': manual}
    directory.mkdir(parents=True)
    (directory / 'games.json').write_bytes(encoded(rows))
    (directory / 'refresh-state.json').write_text(json.dumps(state, indent=2, allow_nan=False) + '\n')
    manifest = {'createdAt': now.astimezone(UTC).isoformat(), 'inputs': before_hashes, 'summary': summary,
                'outputs': {name: digest((directory / name).read_bytes())
                            for name in ('games.json', 'refresh-state.json')}}
    (directory / 'manifest.json').write_text(json.dumps(manifest, indent=2) + '\n')
    return summary


def apply(directory, root=ROOT):
    manifest = json.loads((directory / 'manifest.json').read_text())
    baseline, current_state, schedule, exceptions, provenance = load_inputs(root)
    if manifest['inputs'] != input_hashes(provenance, root):
        raise ValueError('Candidate is stale: an input or deployed file changed; prepare it again')
    for name in ('games.json', 'refresh-state.json'):
        if digest((directory / name).read_bytes()) != manifest['outputs'][name]:
            raise ValueError(f'Candidate changed after preparation: {name}')
    state = json.loads((directory / 'refresh-state.json').read_text())
    expected = merge_refresh(baseline, state, schedule, exceptions)
    if expected != json.loads((directory / 'games.json').read_text()):
        raise ValueError('Candidate does not reproduce from its weather samples')
    old_final = {record['date']: record for record in (current_state or {}).get('records', [])
                 if record['model'] == 'era5'}
    new_records = {record['date']: record for record in state['records']}
    if any(new_records.get(day) != record for day, record in old_final.items()):
        raise ValueError('Candidate changed finalized incremental weather')
    outputs = {path: (directory / 'games.json').read_bytes() for path in SITE_PATHS}
    outputs[STATE_PATH] = (directory / 'refresh-state.json').read_bytes()
    previous = {path: (root / path).read_bytes() if (root / path).exists() else None for path in outputs}
    outputs = {path: body for path, body in outputs.items() if previous[path] != body}
    temporary = []
    replaced = []
    try:
        for path, body in outputs.items():
            target = root / path
            temp = target.with_name(target.name + '.refresh-tmp')
            with temp.open('xb') as handle:
                handle.write(body)
            temporary.append(temp)
        # Detect changes made during validation/preparation before replacing any file.
        if manifest['inputs'] != input_hashes(provenance, root):
            raise ValueError('Inputs changed before apply; prepare a fresh candidate')
        for path in outputs:
            target = root / path
            os.replace(target.with_name(target.name + '.refresh-tmp'), target)
            replaced.append(path)
    except BaseException:
        for path in replaced:
            if previous[path] is None:
                (root / path).unlink()
            else:
                (root / path).write_bytes(previous[path])
        raise
    finally:
        for temp in temporary:
            temp.unlink(missing_ok=True)
    return {'changedFiles': list(outputs), **manifest['summary']}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument('--output-dir', type=Path, help='Write a separate candidate directory for review')
    mode.add_argument('--apply', type=Path, help='Apply a reviewed candidate if all original inputs still match')
    args = parser.parse_args()
    try:
        summary = apply(args.apply) if args.apply else prepare(args.output_dir)
    except (ValueError, KeyError, OSError) as error:
        raise SystemExit(str(error)) from error
    print(json.dumps(summary, indent=2))


if __name__ == '__main__':
    main()
