#!/usr/bin/env node
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Script } from "node:vm";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";

const root = new URL("../", import.meta.url);
for (const path of ["index.html", "almanac/index.html", "test/index.html", "test/almanac/index.html"]) {
  const html = await readFile(new URL(path, root), "utf8");
  for (const [, attributes, source] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (/type="application\/ld\+json"/.test(attributes)) JSON.parse(source);
    else new Script(source, { filename: path });
  }
}
for (const path of ["almanac/hall.js", "test/almanac/hall.js", "scripts/set-weather-message.mjs", "assets/home.js", "assets/game-schedule.js"]) {
  const result = spawnSync(process.execPath, ["--check", new URL(path, root).pathname], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
}
const calendar = spawnSync(process.execPath, ["scripts/build-calendar.mjs", "--check"], { cwd: root, encoding: "utf8" });
assert.equal(calendar.status, 0, calendar.stderr);
const rows = JSON.parse(await readFile(new URL("test/almanac/games.json", root), "utf8"));
const dates = rows.map(row => row[0]);
assert(rows.length >= 4238, "Recovered archive mornings were removed.");
assert.equal(rows.filter(row => row[0] <= "2026-12-04").length, 4238, "Recovered archive size changed; review provenance.");
assert.equal(new Set(dates).size, dates.length, "Duplicate game dates");
assert.deepEqual(dates, [...dates].sort(), "Archive must be chronological");
assert.equal(dates[0], "1999-06-02");
assert(dates.at(-1) >= "2026-12-04");
for (const row of rows) {
  assert.match(row[0], /^\d{4}-\d{2}-\d{2}$/);
  assert(row.length === 11 || row.length === 12);
  for (const v of row.slice(1, 10)) assert(v === null || Number.isFinite(v));
  assert(row[5] >= 0 && row[5] <= 60, "Daylight must be inside the game hour");
  assert.match(row[10], /^\d{2}:\d{2}:\d{2}$/);
  assert(row[0] < "2020-03-18" || row[0] > "2020-08-28", "COVID gap filled");
}
const extras = dates.filter(date => date <= "2026-12-04" && ![1, 3, 5].includes(new Date(date + "T00:00:00Z").getUTCDay()));
assert.deepEqual(extras, ["2022-11-24", "2023-11-23", "2024-11-28", "2026-11-26"]);
for (const date of ["2011-06-22", "2023-12-25", "2021-11-25"]) assert(!dates.includes(date));
const provenance = JSON.parse(await readFile(new URL("data/archive/provenance.json", root), "utf8"));
for (const file of provenance.sourceFiles) {
  const bytes = await readFile(new URL(file.path, root));
  assert.equal(createHash("sha256").update(bytes).digest("hex"), file.sha256, "Source snapshot changed: " + file.path);
}
const reproduction = spawnSync("python3", ["scripts/archive/export_site.py", "--check"], { cwd: root, encoding: "utf8" });
assert.equal(reproduction.status, 0, reproduction.stderr || reproduction.stdout || String(reproduction.error));
assert.equal(rows.filter(row => row[0] <= "2026-12-04").length, provenance.siteRowCount);
console.log(`Syntax, source provenance and archive reproduction passed (${rows.length.toLocaleString("en-US")} archive mornings; exceptions preserved).`);
