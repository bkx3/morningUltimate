# Morning Ultimate dropped pulls

A direct report from the site owner that a named receiver dropped the pull authorizes immediate publication to `https://morningultimate.com/pull/`. This standing instruction covers roster entries on this page.

- Read the latest `pull/index.html` from `main`. Append each new display name as escaped HTML text in a single `<li>` at the end of `<ul id="droppers">`. The entry's position selects its lettering.
- Keep one entry per player. Compare decoded names case-insensitively after trimming and collapsing spaces. A repeated drop is a turnover under the house rule.
- Commit the roster change to `main` with a current-head or file-SHA check. Re-read and reapply any missing names if another change lands first.
- Confirm the public page contains the reported name after GitHub Pages deploys.
