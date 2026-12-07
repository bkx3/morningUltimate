# Development and deployment

## Source and build

This is a static GitHub Pages repo. There is no install step, bundler or generated
production bundle. GitHub Pages serves committed files from `main`.

| Path | Purpose |
| --- | --- |
| `index.html` | Current production homepage; explicit launch approval required to replace it |
| `test/index.html` | Approved homepage design and sample scenarios |
| `test/almanac/` | Staging records, chart, game log and local archive |
| `weather-message.json` | Shared production notice; changing it can affect `/` |
| `scripts/set-weather-message.mjs` | Existing expiring-notice editor |
| `scripts/archive/` | Recovered original builder, source notes and offline site exporter |
| `data/archive/` | Weather source snapshot, original summary, provenance and schedule exceptions |

The game began in 1999. The current weather archive reaches June 1999 through two backfills
extending the original December 2001 snapshot. See `docs/ARCHIVE.md` for the
historical schedule, coverage and download/build commands.

Start with `git status --short --branch`; preserve uncommitted work. On clean main,
run `git fetch origin` and `git pull --ff-only`, then create a working branch.
Do not reset, discard or stash someone else's work to pull.

The handoff baseline is `b658d9d00064fc46301ffb61854aeb9fd54f0bb1`.
On December 7, 2026 the workspace was empty and terminal Git network access failed.
Connected GitHub access supplied the exact commit and files; every blob, tree and
commit hash was verified. The local import is shallow. Run
`git fetch --unshallow origin` when ordinary Git access is available. This import
was not a successful `git pull`.

## Checks and local preview

With Node 22+ and Python 3.10+, from the repo root:

```sh
node scripts/check.mjs
node --test tests/*.test.mjs
python3 scripts/archive/export_site.py --check
python3 -m http.server 4173 --bind 127.0.0.1
```

Open `http://127.0.0.1:4173/test/` or
`http://127.0.0.1:4173/test/almanac/`. Brian also authorized the existing
online `/test/` staging site for this iteration when local serving was unavailable.

The event tests run real chart handlers with a minimal DOM/canvas fixture. They
cover date anchoring, cumulative scale, duplicate events, scrubbing, drag release,
touch transitions, bounds and year changes. They cannot validate native Safari
event delivery or real browser layout.

## Staging checklist

- [ ] Run both checks and `git diff --check`; inspect all changed paths against the
  latest main. Preserve `index.html`, shared assets, root weather notices, CNAME,
  indexing files and other production resources. Keep archive JSON unchanged for
  interaction-only changes.
- [ ] Retain staging navigation and `noindex,nofollow`; bump the `hall.js` URL
  version whenever changing its deployed code.
- [ ] Check records, filters, × buttons, paging, date links, keyboard navigation,
  empty results and mobile overflow in light/dark mode. Filters stay regular-weight;
  revealing a × or Full range must not shift the filters or chart.
- [ ] With a Safari trackpad, pinch at several chart positions, reverse the pinch,
  then scrub both directions without clicking first. Zoom keeps the date under the
  cursor; pan keeps the span and selection. Drag-release must not pick another
  date. Outside-chart gestures and vertical page scrolling must still work.
- [ ] Refresh main, reconcile new work, commit reviewed files, merge only the staging
  changes and push main. No separate build command is needed.
- [ ] Wait for GitHub Pages deployment; verify the new staging script version and
  unchanged production bytes. Get Brian's trackpad result before closing the bugs.

For connector deployment, build a tree on the latest main tree using only reviewed
files, create a commit with current main as parent, then update main with an
expected-head check. If it fails, read and reconcile the new head; never force it.

## Publishing MU Almanac

Production serves its own HTML, JavaScript and archive from `almanac/`. Stage
future changes in `test/almanac/`. To release a reviewed version, run
`node scripts/release-hall.mjs` from the repo root, inspect the production diff,
run the checks above and push to `main`. Verify the live homepage link, chart
and local data after Pages deploys. Reverting the release commit rolls back the
public chart independently of staging.

The release script also maintains redirects from `/hall-of-fame/` and
`/test/hall-of-fame/` to their respective Almanac pages. Keep these paths for shared
links. They carry the full query string and fragment, including selected dates and
chart sections. The former asset URLs continue to serve cached pages.

The first public Hall of Fame release uses the staging version at `4ae0e0e`.

## Production homepage redesign checklist

- [ ] Get Brian's explicit launch approval for the reviewed version at `/`.
- [ ] Revalidate the recovered pipeline before refreshing data. Keep original
  sources, requests, models, timezone, units and aggregation documented; source
  weather responses and a download script were not included in the recovered package.
- [ ] Replace the homepage demo selector with actual schedule/notice logic. Its
  sample dates and conditions must not become real notices.
- [ ] Show the small gray noteworthy line in place of the ordinary weather aside.
  Preserve desktop left alignment, mobile centering and nonbreaking last words.
  Link only the record phrase with metric/year/date targeting the intended entry.
  Current demo links are metric-only and need that integration.
- [ ] Forecast records use uncertainty (“might”); calculated daylight may use “will.”
  Daylight minutes do not mean cloud-free weather.
- [ ] Calculate first/last full-hour games for every uninterrupted daylight stretch,
  including spring DST interruption/return and autumn gap/fall-back return.
- [ ] Prioritize one-off holiday/venue notices, require a Pacific expiry and restore
  normal behavior automatically. Test before/at/after expiry and across DST.
- [ ] Separate 8 a.m. starts, announcement vs. confirmed play, and modeled weather
  vs. airport observations. Serve prepared local data, not a visitor weather API call.
- [ ] Keep private archives and contact info out. Review MU Almanac path,
  links, canonical URL, staging badges, indexing and sitemap intentionally.
- [ ] Record the release commit, verify production and retain a rollback commit.

Existing production weather API calls are inherited behavior to address during
the approved launch; this staging chart update does not modify them.

## Rollback

Revert the specific staging commit with a new commit, preserving unrelated later
work. Push through the same checks, then verify Pages and unchanged production.
Do not force-reset main.
