# Morning Ultimate

- Read `README.md`, `docs/DEVELOPMENT.md` and `docs/ARCHIVE.md` before changing the site.
- `/` and `/almanac/` are live. Stage further design changes under `test/`
  until Brian approves release. A push to `main` publishes both trees, so check the complete diff.
- Preserve the approved homepage design, regular-weight MU Almanac filters,
  reserved space for small × controls, and the existing record-first order.
- Keep the MU Almanac header to the title alone: no eyebrow, subtitle or introductory paragraph.
- The game began in 1999. Use “Playing since 1999.” The founding month/day and schedule-expansion dates remain unconfirmed.
- Scope weather superlatives to the archive. The original snapshot begins in December 2001, with backfills through June 1999. Use today's M/W/F comparison baseline and document how historical weekdays and venues evolved.
- Run `node scripts/check.mjs` and `node --test tests/*.test.mjs` for chart changes.
  Event tests cannot validate native Safari gestures. Get Brian's trackpad check
  on the agreed preview before treating the Safari bugs as resolved.
- The original archive is recovered under `scripts/archive/` and `data/archive/`.
  Run `python3 scripts/archive/export_site.py --check` to reproduce the site data.
  Preserve the explicit schedule exceptions; the source CSV includes unplayed dates.
  Write candidates to a separate path and review before replacing deployed JSON.
- Keep the Almanac current after completed games. The daily postgame refresh is
  authorized to publish reviewed data updates directly to `main`; follow
  `docs/DEVELOPMENT.md#refreshing-the-almanac-after-games`. Use the incremental
  refresh command, retain the immutable baseline and keep all four JSON copies
  identical. Replace provisional IFS with ERA5 as it becomes available. Never
  append future or in-progress games, fill missing weather with forecasts, or
  treat changed venues or start times as ordinary Mayfield games.
- Preserve COVID and individual cancellations, Thanksgiving exceptions, play
  evidence labels, the 7–8 a.m. window, and modeled-weather attribution.
- Serve prepared weather data locally. Do not publish private group messages,
  contact information or raw source archives.
