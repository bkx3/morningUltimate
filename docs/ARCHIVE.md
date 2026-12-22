# Archive and data sources

## Baseline and evidence

Playing since 1999 is supported by an owner-confirmed historical account from 2024.
The game began on Wednesdays and rotated among fields. Mondays and Wednesdays
at Mayfield followed, with Fridays added later. The founding month and day and
the dates of those schedule changes remain unconfirmed.

The original weather snapshot starts on December 7, 2001. The recovered baseline
contains 4,238 mornings from Wednesday, June 2, 1999 through December 4, 2026.
The incremental refresh below adds completed games after that baseline and
replaces its provisional weather as ERA5 becomes available. The weather coverage
boundary is June 1, 1999. June 2 is the first scheduled morning in that range.
The date of the first game is still unknown.

The comparison baseline applies today's Monday/Wednesday/Friday, 7–8 a.m. schedule
in `America/Los_Angeles`. Historical weekdays and venues evolved, so this calendar
baseline may include mornings before the full schedule was established. The
source CSVs retain their inherited `assumed_played` status, with confirmed play
and announcements distinguished in the exception manifest. Use Pacific civil
time and its historical daylight-saving rules.

Write the homepage weather line as players talking to each other. Use “our game”
and “we played” with a specific comparison date, season, year or “on record.”
Keep forecasts conditional with “might.” Records still use the documented
weather coverage, which starts after the game was founded.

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

`test/almanac/games.json` is a chronological array of row arrays. It contains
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

The recovered snapshot has the model flag on Dec 2 and Dec 4, 2026. The ongoing
refresh removes it when ERA5 replaces provisional weather and applies it to newer
games awaiting ERA5. Flagged rows remain in the explorer but are excluded from
modeled weather record cards. Their details identify the provisional model.
Daylight is calculated independently and may still use those dates. The recovered
implementation and retrieval parameters are preserved below.

## Sources and comparisons

The current page attributes weather to
[Open-Meteo historical weather](https://open-meteo.com/en/docs/historical-weather-api)
and Copernicus ERA5, with provisional ECMWF IFS for the newest games. ERA5 is modeled weather,
not a field sensor reading. Retain [CC BY 4.0 attribution](https://open-meteo.com/en/pricing).

Palo Alto Airport observations are a separate cross-check. The recovered CSV has
`kpao_*` columns from Iowa Environmental Mesonet station PAO (KPAO). The builder
uses reports timestamped in [07:00, 08:00) Pacific, converts knots to mph and keeps
missing/unreported readings blank. The snapshot has temperature observations for
3,305 of its 3,913 baseline dates; these coverage counts include dates later excluded
from the site. Airport values are not included in the site's modeled record rankings.
The June 1999–December 2001 backfills contain modeled weather and calculated
daylight only. Airport observations for those rows are missing.

Daylight uses the [standard sunrise convention](https://gmd-prod.cmdl.noaa.gov/grad/solcalc/calcdetails.html)
at Mayfield. Count only minutes after sunrise inside 7–8 a.m.: sunrise at 7:20
means 40 minutes; before 7 means 60. This does not measure sunny weather or account
for clouds or hills. There are no field lights for this game. Modeled solar radiation is a separate metric.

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

Two additional source CSVs extend the weather coverage:

| Source in `data/archive/` | First and last scheduled mornings | Added mornings |
| --- | --- | ---: |
| `weather-backfill-1999-2000.csv` | June 2, 1999–May 31, 2000 | 157 |
| `weather-backfill-2000-2001.csv` | June 2, 2000–December 5, 2001 | 237 |

The three immutable source CSVs cover 4,307 regular mornings. Removing the 71 COVID slots
and two cancellations, then adding the four Thursday exceptions, yields 4,238
baseline dates. These counts describe the recovered snapshot, not the growing
live archive.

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
exclusions and supplemental games, and merges `refresh-state.json` when present.
It keeps ERA5/IFS fields distinct. Numeric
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

## Incremental updates after completed games

`scripts/archive/refresh.py` prepares a separate candidate using the original
Mayfield coordinates, UTC hourly data, Fahrenheit and mph, and the same 7–8 a.m.
aggregation and sunrise calculation as the recovered builder. It requests only
missing dates and dates whose weather is still provisional. Its source is the
Open-Meteo Historical Weather API with ERA5 and ECMWF IFS explicitly selected.
It never imports the homepage's NWS forecast or dates whose game has not ended.

ERA5 normally arrives with about a five-day delay, according to the
[provider's historical-data documentation](https://open-meteo.com/en/docs/historical-weather-api).
Completed mornings can use ECMWF IFS in the meantime. A complete ERA5 result
replaces the provisional weather on a later run; finalized weather is then left
alone. Provisional rows do not participate in weather record rankings. A missing
or invalid response does not erase an existing valid row. Missing new readings
remain pending for retry.

`data/archive/refresh-state.json` stores only incremental source samples, model
identities, request receipts and game evidence needed for offline reproduction.
The original CSVs, historical provenance and original builder remain unchanged.
Ordinary schedule entries are still assumed played; an extra-game announcement
does not become confirmation that people played. Existing historical evidence
labels remain intact. The public schedule governs new cancellations and explicit
extra games. Games moved away from Mayfield or outside 7–8 a.m. are reported for
separate handling rather than folded into this comparison.

The daily postgame task checks after the game window, including non-game days so
late data and pending ERA5 can be retried. Follow
[the postgame refresh procedure](DEVELOPMENT.md#refreshing-the-almanac-after-games)
to prepare, review, apply, validate and publish a candidate. The four current and
legacy `games.json` copies must always agree. The apply step rejects stale input
hashes. The offline exporter validates both the preserved baseline and the
incremental source samples before comparing the deployed data.

To reproduce only the frozen recovered snapshot, use `--baseline-only` with a new
`--output` path. Regression tests for fixed historic examples use this snapshot;
the site checks validate the growing archive independently.

## Extending an earlier period

`fetch_era5.py` fetches annual UTC hourly responses with all five weather variables,
validates units and completeness, and writes both builder input layouts plus request
receipts. `build.py` keeps the recovered calculations and adds `--start` while
preserving its original positional arguments. Its daylight-saving assertion now
accepts a period containing only one UTC offset, as well as periods spanning both.

Rebuild the June 1999 extension from ERA5 with:

```sh
python3 scripts/archive/fetch_era5.py 1999-06-01 2000-06-02 /tmp/ultimate-raw-1999
printf '%s\n' 'station,valid,tmpf,sknt,gust,p01i' > /tmp/ultimate-raw-1999/pao.csv
python3 scripts/archive/build.py /tmp/ultimate-raw-1999 /tmp/ultimate-backfill-1999 2000-06-01 --start 1999-06-01
```

The header-only airport input leaves observations missing. June 2, 2000 was
downloaded for comparison with the first row of the adjoining CSV. Building
that date separately reproduced all 32 fields. The exported extension ends on
May 31, the last scheduled morning before the overlap. Request parameters, units,
grid point, raw-response hashes and retrieval times are in
`data/archive/backfill-provenance-1999-2000.json`.

To reproduce the June 2000 extension, use separate input and output directories,
download June 1, 2000 through December 7, 2001, and build through December 6,
2001. The December 7 comparison matched every non-airport field in the original
snapshot. Its retrieval receipts are in `data/archive/backfill-provenance.json`.

When the founding month/day or schedule-change dates are confirmed, update the
history fields in `schedule-exceptions.json`. Any change to weather coverage needs
its own candidate export and review. Keep the MU Almanac header title-only.

`node scripts/check.mjs` protects ordering, exceptions, the COVID gap, schema and
recovered source hashes, then reproduces every site row with the offline exporter.
The original 4,238-row baseline is checked separately from incremental additions;
routine growth must not require editing a hardcoded last date or row count.
