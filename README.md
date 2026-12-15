# Morning Ultimate

Static site for the Palo Alto morning Ultimate pickup game.

The site is designed to be hosted from GitHub Pages at `morningultimate.com`.

## Development and staging

There is no compilation or production build: GitHub Pages serves the committed files from `main`.

- Production: `/` (`index.html`). Explicit launch approval is required to replace it.
- Homepage design preview: `/test/` (`test/index.html`). These are sample scenarios, not live forecasts.
- Live site: [MU Almanac](https://morningultimate.com/almanac/). Prepare an approved update with `node scripts/release-hall.mjs`.
- [MU Almanac preview](https://morningultimate.com/test/almanac/). The archive comes from its local `games.json`.

Run the checks with Node 22 or newer and Python 3.10 or newer:

```sh
node scripts/check.mjs
node --test tests/*.test.mjs
python3 scripts/archive/export_site.py --check
```

For a local preview, run `python3 -m http.server 4173 --bind 127.0.0.1` from the
repository root and open `http://127.0.0.1:4173/test/almanac/`.
The same files can be reviewed [online](https://morningultimate.com/test/almanac/).
See [development and deployment](docs/DEVELOPMENT.md) for the staging and launch
checklists, and [the archive guide](docs/ARCHIVE.md) for sources and schedule exceptions.

## Apple Maps

The map area is Apple Maps-only. A live embedded Apple map requires a MapKit JS token from Apple Developer; once available, set `window.MORNING_ULTIMATE_MAPKIT_TOKEN` before the closing page script in `index.html`.

## Weather at first pull

Run `node scripts/build-weather.mjs` to prepare the next Mayfield forecasts in
`data/game-weather.json`. The homepage compares unusual 7 a.m. temperatures with
archived first pulls. It links the comparison to the relevant MU Almanac game.
The [weather refresh guide](docs/DEVELOPMENT.md#refreshing-the-weather-line)
covers sources, thresholds, expiry and publishing.

## Almanac updates after games

The Almanac is refreshed after completed games, with a daily morning check after
the regular 7–8 a.m. Pacific window. Daily checks also catch announced extra games,
retry delayed data and replace provisional ECMWF IFS weather with ERA5 when it
arrives. New games appear in the explorer when data is available;
provisional weather stays out of weather record rankings.

`python3 scripts/archive/refresh.py --output-dir /tmp/mu-almanac-candidate`
prepares a separate candidate. Use a new directory for each run, review the
report, and apply it with `python3 scripts/archive/refresh.py --apply /tmp/mu-almanac-candidate`.
The [postgame refresh guide](docs/DEVELOPMENT.md#refreshing-the-almanac-after-games)
documents validation and publication. Original historical source snapshots remain
unchanged and the complete current archive can still be reproduced offline.

## Temporary Weather-Line Message

Use `weather-message.json` for a temporary message. A schedule notice such as a
field change comes first. Otherwise the homepage displays nonempty `text` until
`expiresAt`, then resumes the normal weather line automatically.

Current inactive state:

```json
{
  "text": "",
  "expiresAt": ""
}
```

Active state:

```json
{
  "text": "Field closed today",
  "expiresAt": "2026-07-17T08:30:00-07:00"
}
```

### Updating It

Use the helper script whenever possible:

```sh
node scripts/set-weather-message.mjs "Field closed today" "2026-07-17"
```

With a plain `YYYY-MM-DD` date, the message stays active through the end of that date in Pacific time. Use an ISO date-time with a timezone offset when you want an exact expiration time:

```sh
node scripts/set-weather-message.mjs "Field closed today" "2026-07-17T08:30:00-07:00"
```

The helper writes `expiresAt` as UTC ISO in `weather-message.json`; that is expected.

### Notes For Codex

When asked to update this message:

1. Clarify relative dates against the current Pacific date if needed. For example, "until Wednesday's game" means use the Wednesday game start time, `07:00` Pacific, unless the user says to keep it up through the end of the game.
2. Run `node scripts/set-weather-message.mjs "<message>" "<expiration>"`.
3. Confirm `weather-message.json` contains the requested text and a future `expiresAt`.
4. Run `node --check scripts/set-weather-message.mjs`.
5. If the user asks for it to be live, commit and push the change to the branch that GitHub Pages deploys from, currently `main`.
6. Do not change `index.html` for normal message updates.

## Game calendar and schedule changes

Players can subscribe from the homepage or use the permanent feed at
[games.ics](https://morningultimate.com/games.ics). The public schedule is in
`data/game-schedule.json`. The homepage reads this file directly. The calendar
uses the same entries and follows Pacific daylight saving time automatically.

When Brian announces a change, edit the entry in `exceptions` for the Pacific
date. Keep prior exceptions and the series' original `firstDate`. Include only
public game details. The feed begins the week of the existing November 2026
Thanksgiving listing. The historical weather archive has its own evidence rules.

| Announcement | Example value for that date |
| --- | --- |
| Extra holiday game at the usual time and field | `{ "title": "Thanksgiving game" }` |
| Extra holiday game at 8 | `{ "title": "Thanksgiving game", "start": "08:00", "end": "09:00" }` |
| Field change, same time | `{ "location": "Greer Park, Palo Alto, CA" }` |
| Cancellation | `{ "canceled": true }` |

An entry on a regular game day updates just that occurrence. An entry on another
weekday adds one game. Combine time, title and location when needed. When
canceling an announced extra, keep its entry, add `"canceled": true` and retain
its times. To move a game to a different date, cancel the old date and enter
the new one. Only the holiday dates explicitly announced belong here.

Set `updated` to the current UTC time (`YYYY-MM-DDTHH:MM:SSZ`) on every change.
This advances the calendar revision. Run these commands and commit the schedule
and rebuilt feed together, then push to `main`.

```sh
node scripts/build-calendar.mjs
node scripts/check.mjs
node --test tests/*.test.mjs
```

After Pages deploys, verify the published feed and the next game on the homepage.
The homepage rechecks the schedule while open. Subscribers receive changes on
their calendar app's refresh cycle. For a last-minute field move, also use the
group's usual communication channel.
