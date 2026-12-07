# Archive and data sources

## Baseline and evidence

The current JSON contains 3,844 dates, December 7, 2001 through December 4, 2026.
Baseline: Monday/Wednesday/Friday, 7–8 a.m. in `America/Los_Angeles`, assumed played
unless there is evidence otherwise. These are not all independently confirmed
games. Use Pacific civil time, including daylight saving; never a fixed UTC offset.

Mayfield (`37.423093, -122.143545`) is the fixed weather reference, not a claim that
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
but are excluded from all-time modeled weather record cards. Daylight is calculated
independently and may still use those dates. Recover the exact retrieval and
sunrise implementation before regenerating values.

## Sources and comparisons

The current page attributes weather to
[Open-Meteo historical weather](https://open-meteo.com/en/docs/historical-weather-api)
and Copernicus ERA5, with the ECMWF IFS exceptions above. ERA5 is modeled weather,
not a field sensor reading. Retain [CC BY 4.0 attribution](https://open-meteo.com/en/pricing).

Palo Alto Airport observations are a separate cross-check. The handoff repo contains
no observation series, station metadata or reconciliation script. Keep recovered
observations in a distinct series with station, timezone, units and provenance.
Never silently mix observations into the ERA5 record rankings.

Daylight uses the [standard sunrise convention](https://gmd-prod.cmdl.noaa.gov/grad/solcalc/calcdetails.html)
at Mayfield. Count only minutes after sunrise inside 7–8 a.m.: sunrise at 7:20
means 40 minutes; before 7 means 60. This does not measure sunny weather or account
for clouds, hills or field lights. Modeled solar radiation is a separate metric.

For future homepage callouts, compare full-hour status with the neighboring eligible
games after schedule exceptions. Show only each uninterrupted stretch's first and
last game. Clock changes can produce multiple stretches within the same year.
The staging homepage demonstrates cases using sample 2027 dates; it does not
contain the calculation engine.

## Pipeline recovery

No archive/weather/daylight backfill scripts were checked in at the handoff
baseline; the only script edited the weather message. Preserve the JSON until
Brian's original archive and backfill code are inspected. No regeneration is part
of the Safari interaction change.

Document recovered source/model requests, versions, units, sampling boundaries,
sunrise convention, timezone, retrieval time, lag handling and validation against
the existing rows. Check reproducible scripts and a minimal public exceptions
manifest into the repo. Keep raw messages, sender identities, contact info and
private attachments out of GitHub and the deployed site.

`node scripts/check.mjs` protects the current count, ordering, exceptions, COVID gap
and schema. Intentional archive additions need a provenance review and an update
to that baseline check.
