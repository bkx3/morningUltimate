#!/usr/bin/env python3
"""Download historical ERA5 inputs for the archive builder, once per year."""
import argparse
import hashlib
import json
from datetime import date, datetime, timezone
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import urlopen

VARIABLES = ['temperature_2m', 'wind_speed_10m', 'precipitation',
             'shortwave_radiation', 'wind_gusts_10m']


def fetch(start, end, directory):
    for year in range(start.year, end.year + 1):
        first, last = max(start, date(year, 1, 1)), min(end, date(year, 12, 31))
        parameters = {
            'latitude': 37.4229218, 'longitude': -122.1435578,
            'start_date': first.isoformat(), 'end_date': last.isoformat(),
            'hourly': ','.join(VARIABLES), 'models': 'era5',
            'temperature_unit': 'fahrenheit', 'wind_speed_unit': 'mph', 'timezone': 'UTC',
        }
        url = 'https://archive-api.open-meteo.com/v1/archive?' + urlencode(parameters)
        with urlopen(url, timeout=60) as response:
            body = response.read()
        data = json.loads(body)
        if data.get('utc_offset_seconds') != 0:
            raise ValueError('Weather response must use UTC')
        units = data['hourly_units']
        expected_units = {'temperature_2m': '°F', 'wind_speed_10m': 'mp/h',
                          'wind_gusts_10m': 'mp/h', 'precipitation': 'mm',
                          'shortwave_radiation': 'W/m²'}
        for key, expected in expected_units.items():
            if units.get(key) != expected:
                raise ValueError(f'Unexpected unit for {key}: {units.get(key)}')
        hours = data['hourly']
        for key in VARIABLES:
            if len(hours[key]) != len(hours['time']) or any(v is None for v in hours[key]):
                raise ValueError(f'Incomplete ERA5 series: {key}')
        for folder in ['official', 'gust-era5', 'provenance']:
            (directory / folder).mkdir(parents=True, exist_ok=True)
        # The builder reads its four ordinary fields and gusts independently.
        # Both files retain the complete, identical source response.
        for folder in ['official', 'gust-era5']:
            (directory / folder / f'era-{year}.json').write_bytes(body)
        receipt = {'url': url, 'parameters': parameters,
                   'retrievedAt': datetime.now(timezone.utc).isoformat(),
                   'sha256': hashlib.sha256(body).hexdigest(),
                   'sourceMetadata': {key: value for key, value in data.items() if key != 'hourly'},
                   'hours': len(hours['time'])}
        (directory / 'provenance' / f'era-{year}.json').write_text(json.dumps(receipt, indent=2) + '\n')
        print(f'Downloaded {year}: {len(hours["time"]):,} hourly samples', flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('start', type=date.fromisoformat)
    parser.add_argument('end', type=date.fromisoformat)
    parser.add_argument('directory', type=Path)
    args = parser.parse_args()
    if args.start > args.end:
        parser.error('Start date must not follow end date')
    fetch(args.start, args.end, args.directory)


if __name__ == '__main__':
    main()
