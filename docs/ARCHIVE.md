# Archive and data sources

## Baseline and evidence

Playing since 1999 is supported by an owner-confirmed historical account from 2024.
The game began on Wednesdays and rotated among fields. Mondays and Wednesdays
at Mayfield followed, with Fridays added later. The founding month and day and
the dates of those schedule changes remain unconfirmed.

The original weather snapshot starts on December 7, 2001. The current staging
archive includes a later backfill requested by Brian and contains 4,081 dates
from June 2, 2000 through December 4, 2026. `startDate` is June 1, 2000, the
coverage boundary for that backfill.

The comparison baseline applies today's Monday/Wednesday/Friday, 7–8 a.m. schedule
in `America/Los_Angeles`. Historical weekdays and venues evolved, so this calendar
baseline may include mornings before the full schedule was established. The
source CSVs retain their inherited `assumed_played` status, with confirmed play
and announcements distinguished in the exception manifest. Use Pacific civil
time and its historical daylight-saving rules.

Public record claims use “coldest in the archive,” “hottest in the archive” and
equivalent scoped wording. Forecast comparisons retain uncertainty such as
“might.” The founding year and the weather coverage dates have separate metadata.

Mayfield (`37.4229218, -122.1435578`) is the recovered builder's fixed weather reference, not a claim that
every game took place there. Record other start times separately.

| Pacific date(s) | Treatment | Status from the existing archive/handoff |
| --- | --- | --- |
| Mar 18–Aug 28, 2020, inclusive | Exclude; retain visible COVID pause | Regular schedule resumes Aug 31 |
| Jun 22, 2011 | Exclude | Confirmed cancellation |
| Dec 25, 2023 | Exclude | Confirmed cancellation |
| Nov 25, 2021, Thanksgiving | Outside 7–8 a.m. comparison | 8 a.m. start |
| Nov 24, 2022, Thanksgiving | Extra Thursday at 7 a.m. | Announced; play unconfirmed |
| Nov 23, 2023, Thanksgiving | Extra Thursday included | Confirmed played |
| Nov 28, 2024, Thanksgiving | Extra Thursday included | Confirmed played |
| Nov 26, 2026, Thanksgiving | Extra Thursday included | Confirmed played |

These are the exceptions already reflected in `games.json`, not a complete
inventory of all holiday games. Do not add a repeating Thanksgiving rule without
evidence of start time and play/announcement status.

## Compact JSON schema

`test/hall-of-fame/games.json` is a chronological array of row arrays. It contains
values, not private source messages.

| Index | Meaning | Units / interpretation |
| --- | --- | --- |
| 0 | Pacific game date | `YYYY-MM-DD` |
| 1 | Low temperature | °F; lower of 7 and 8 a.m. samples |
| 2 | High temperature | °F; higher sample |
| 3 | Sustained wind | mph; mean of both samples |
| 4 | Gust | mph; higher sampled gust, not measured full-hour peak |
| 5 | Daylight inside game window | Minutes after sunrise, clamped to 0–60 |
| 6 | Precipitation | mm; hour ending at 8 a.m. |
| 7 | Surface solar radiation | W/m²; modeled mean for hour ending at 8 a.m. |
| 8 | Temperature at 7 a.m. | °F |
| 9 | Temperature at 8 a.m. | °F |
| 10 | Local sunrise | `HH:MM:SS` |
| 11, optional | Alternative model flag | Truthy for ECMWF IFS; absent for ERA5 |

The model flag appears on Dec 2 and Dec 4, 2026. Those rows remain in the explorer
but are excluded from modeled weather record cards for the archive. Daylight is calculated
independently and may still use those dates. The recovered implementation and
retrieval parameters are preserved below.

## Sources and comparisons

The current page attributes weather to
[Open-Meteo historical weather](https://open-meteo.com/en/docs/historical-weather-api)
and Copernicus ERA5, with the ECMWF IFS exceptions above. ERA5 is modeled weather,
not a field sensor reading. Retain [CC BY 4.0 attribution](https://open-meteo.com/en/pricing).

Palo Alto Airport observations are a separate cross-check. The recovered CSV has
`kpao_*` columns from Iowa Environmental Mesonet station PAO (KPAO). The builder
uses reports timestamped in [07:00, 08:00) Pacific, converts knots to mph and keeps
missing/unreported readings blank. The snapshot has temperature observations for
3,305 of its 3,913 baseline dates; these coverage counts include dates later excluded
from the site. Airport values are not included in the site's modeled record rankings.
Airport reports were not fetched for the June 2000–December 2001 extension;
the new source rows retain missing airport values rather than filling with zeros.

Daylight uses the [standard sunrise convention](https://gmd-prod.cmdl.noaa.gov/grad/solcalc/calcdetails.html)
at Mayfield. Count only minutes after sunrise inside 7–8 a.m.: sunrise at 7:20
means 40 minutes; before 7 means 60. This does not measure sunny weather or account
for clouds, hills or field lights. Modeled solar radiation is a separate metric.

For future homepage callouts, compare full-hour status with the neighboring eligible
games after schedule exceptions. Show only each uninterrupted stretch's first and
last game. Clock changes can produce multiple stretches within the same year.
The staging homepage demonstrates cases using sample 2027 dates; it does not
contain the calculation engine.

## Recovered pipeline

The original package was recovered on December 7, 2026. Its `build.py` is preserved
byte for byte at `scripts/archive/build_original.py`; its documentation is preserved at
`scripts/archive/SOURCE_README.md`. `data/archive/weather-baseline.csv` and
`source-summary.json` retain the original weather-only snapshot. Source-file hashes
and the reconciliation are recorded in `data/archive/provenance.json`.

The source has 3,913 regular M/W/F dates, all labeled assumed played. It predates
the COVID/cancellation/holiday corrections. All 3,840 dates shared with the site
match every exported value, including sunrise and IFS fallback. To reach the site's
original 3,844 dates, remove 71 COVID slots and two cancellations, then add four Thanksgiving
extras. The source summary's counts/rankings describe the unfiltered baseline,
so it must not replace the site's corrected records.

The June 2000 extension adds 237 regular mornings through December 5, 2001, using
`data/archive/weather-backfill-2000-2001.csv`. The two source CSVs total 4,150
regular slots; applying the same exclusions and extras produces 4,081 site dates.
All original 3,844 site rows remain unchanged. The extended modeled heat record is
81.7°F on June 14, 2000; the other record cards retain their previous dates/values.

`data/archive/schedule-exceptions.json` records those exclusions, special-game
times, play/announcement status and the excluded 8 a.m. Thanksgiving game. The
four supplementary weather rows are preserved from the previously deployed
archive at `b658d9d`; their original weather responses were not in the package.

Reproduce every current site value offline, without changing the JSON:

```sh
python3 scripts/archive/export_site.py --check
```

Write a candidate to a new file for review:

```sh
python3 scripts/archive/export_site.py --output /tmp/morning-ultimate-games.json
```

The exporter refuses to overwrite the deployed file or an existing candidate.
It reads the source list from `provenance.json`, validates Pacific start/end times,
rejects duplicate dates across sources, applies the archive coverage boundary,
exclusions and supplemental games, and keeps ERA5/IFS fields distinct. Numeric
equality of a candidate does not require identical JSON whitespace or integer/decimal
formatting. Pass `--source` repeatedly to compare a different set of input snapshots.

To refresh from raw weather instead, follow `scripts/archive/SOURCE_README.md`:
the original builder reads annual Open-Meteo ERA5 JSON at the coordinate above,
in UTC with Fahrenheit/mph; gust JSON is separate; recent ECMWF IFS is a separate
fallback input. It also reads IEM PAO observations. Raw source responses and a
downloader were not included, so the checked-in CSV provides the reproducible
historical baseline. Keep a new raw refresh separate, review model revisions and
coverage, then run the site exporter with `--source` pointing to the new CSV.

The original SQLite database passed its integrity check and contains the same
3,913-row dataset plus source metadata. It is retained in the supplied package;
the CSV is checked in for portability instead of duplicating it as a binary DB.
No private messages, sender identities, contact information or private attachments
are included in the checked-in source snapshot.

## Extending an earlier period

`fetch_era5.py` fetches annual UTC hourly responses with all five weather variables,
validates units and completeness, and writes both builder input layouts plus request
receipts. `build.py` keeps the recovered calculations and adds `--start` while
preserving its original positional arguments. Its daylight-saving assertion now
accepts a period containing only one UTC offset, as well as periods spanning both.

The June backfill used:

```sh
python3 scripts/archive/fetch_era5.py 2000-06-01 2001-12-07 /tmp/ultimate-raw
```

Supply `pao.csv` separately for observed airport data. For an explicitly modeled-only
backfill, an empty CSV with the `station,valid,tmpf,sknt,gust,p01i` header produces
missing airport observations. Then build the requested date range:

```sh
python3 scripts/archive/build.py /tmp/ultimate-raw /tmp/ultimate-backfill 2001-12-06 --start 2000-06-01
```

December 7 was downloaded only to calibrate against the existing boundary row.
All its non-airport fields, including sunrise, matched the frozen source exactly.
Requests, UTC offset, units, returned grid point/elevation, timestamps and raw-response
hashes are recorded in `data/archive/backfill-provenance.json`. Raw responses live
in the build workspace; the derived source CSV is the durable offline input.

When the founding month/day or schedule-change dates are confirmed, update the
history fields in `schedule-exceptions.json`. Any change to weather coverage needs
its own candidate export and review. Keep the Hall of Fame header title-only.

`node scripts/check.mjs` protects the current count, ordering, exceptions, COVID gap,
schema and recovered source hashes, then reproduces every site row with the offline
exporter. Intentional archive additions need a provenance review and an update to
that baseline check.
