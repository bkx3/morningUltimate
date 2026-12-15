#!/usr/bin/env python3
"""Reproduce the site's archive offline; never overwrite the deployed data."""
import argparse
import csv
import json
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / 'data/archive'
SITE = ROOT / 'test/almanac/games.json'


def number(value):
    return float(value) if value else None


def source_rows(sources):
    if isinstance(sources, Path):
        sources = [sources]
    for source in sources:
        with source.open(newline='') as handle:
            yield from csv.DictReader(handle)


def site_row(row):
    era = [number(row['era5_temp_7_f']), number(row['era5_temp_8_f'])]
    fallback = [number(row['ifs_fallback_temp_7_f']), number(row['ifs_fallback_temp_8_f'])]
    use_ifs = None in era and None not in fallback
    prefix = 'ifs_fallback_' if use_ifs else 'era5_'
    temperatures = fallback if use_ifs else era
    low, high = (None, None) if None in temperatures else (min(temperatures), max(temperatures))
    return [
        row['game_date'], low, high,
        number(row[prefix + 'wind_avg_mph']),
        number(row[prefix + 'largest_sampled_gust_mph']),
        number(row['daylight_minutes_7_to_8']),
        number(row['ifs_fallback_precip_mm' if use_ifs else 'era5_precip_7_to_8_mm']),
        number(row['ifs_fallback_solar_avg_wm2' if use_ifs else 'era5_solar_7_to_8_avg_wm2']),
        *temperatures, row['sunrise_local'][11:19],
    ] + ([1] if use_ifs else [])


def export(source, exceptions):
    zone = ZoneInfo(exceptions['timezone'])
    cancelled = {item['date'] for item in exceptions['cancellations']}
    outside = {item['date'] for item in exceptions['outOfWindow']}
    seen, games = set(), {}
    for row in source_rows(source):
        date = row['game_date']
        if date in seen:
            raise ValueError(f'Duplicate source date: {date}')
        seen.add(date)
        start = datetime.fromisoformat(row['start_utc'])
        end = datetime.fromisoformat(row['end_utc'])
        if start.tzinfo is None or end.tzinfo is None:
            raise ValueError(f'Missing UTC offset: {date}')
        start, end = start.astimezone(zone), end.astimezone(zone)
        if (start.date().isoformat() != date or end.date() != start.date()
                or start.strftime('%H:%M:%S') != exceptions['start'] + ':00'
                or end.strftime('%H:%M:%S') != exceptions['end'] + ':00'):
            raise ValueError(f'Unexpected game window: {date}')
        if start.isoweekday() not in exceptions['weekdays']:
            raise ValueError(f'Non-regular date needs an explicit exception: {date}')
        paused = any(p['start'] <= date <= p['end'] for p in exceptions['pauses'])
        if (not paused and date not in cancelled and date not in outside
                and date >= exceptions.get('startDate', '0001-01-01')):
            games[date] = site_row(row)
    for extra in exceptions['extraGames']:
        date = extra['date']
        if extra['start'] != exceptions['start'] or extra['end'] != exceptions['end']:
            raise ValueError(f'Extra game outside comparison window: {date}')
        if date in games or date in cancelled or date in outside:
            raise ValueError(f'Conflicting schedule exception: {date}')
        if any(p['start'] <= date <= p['end'] for p in exceptions['pauses']):
            raise ValueError(f'Extra game inside a pause: {date}')
        if extra['row'][0] != date or extra['status'] not in ('announced', 'confirmed_played'):
            raise ValueError(f'Invalid extra-game evidence: {date}')
        games[date] = extra['row']
    return [games[date] for date in sorted(games)]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, action='append', help='Source CSV; repeat for multiple snapshots')
    parser.add_argument('--exceptions', type=Path, default=DATA / 'schedule-exceptions.json')
    parser.add_argument('--baseline-only', action='store_true', help='Export only the frozen recovered sources and historical exceptions')
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--check', action='store_true', help='Compare values with the deployed JSON (default)')
    mode.add_argument('--output', type=Path, help='Write a candidate to a new file for review')
    args = parser.parse_args()
    sources = args.source
    if sources is None:
        provenance = json.loads((DATA / 'provenance.json').read_text())
        sources = [ROOT / path for path in provenance['weatherSources']]
    rows = export(sources, json.loads(args.exceptions.read_text()))
    if not args.baseline_only and args.source is None:
        from refresh import STATE_PATH, merge_refresh
        state_path = ROOT / STATE_PATH
        state = json.loads(state_path.read_text()) if state_path.exists() else None
        rows = merge_refresh(rows, state, json.loads((ROOT / 'data/game-schedule.json').read_text()),
                             json.loads(args.exceptions.read_text()))
    if args.output:
        from refresh import SITE_PATHS
        if args.output.resolve() in {(ROOT / path).resolve() for path in SITE_PATHS}:
            parser.error('Write a separate candidate, review its diff, then promote it explicitly.')
        with args.output.open('x') as handle:
            handle.write(json.dumps(rows, separators=(',', ':')) + '\n')
        print(f'Wrote {len(rows):,} games to {args.output}')
    else:
        if args.baseline_only:
            raise SystemExit('--baseline-only requires --output; the deployed archive includes incremental updates.')
        from refresh import SITE_PATHS
        for path in SITE_PATHS:
            if rows != json.loads((ROOT / path).read_text()):
                raise SystemExit(f'Archive differs from {path}; review the sources and schedule exceptions.')
        print(f'Reproduced all {len(rows):,} site rows from recovered sources, explicit exceptions and incremental weather.')


if __name__ == '__main__':
    main()
