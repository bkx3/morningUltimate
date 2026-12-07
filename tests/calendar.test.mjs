import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { gameOn, nextGame } from "../assets/game-schedule.js";
import { buildCalendar } from "../scripts/build-calendar.mjs";

const source = JSON.parse(await readFile(new URL("../data/game-schedule.json", import.meta.url), "utf8"));
const fixture = {
  ...source, firstDate: "2026-11-23", weekdays: [1, 3, 5], start: "07:00", end: "08:00",
  exceptions: {
    "2026-11-26": { title: "Thanksgiving game", start: "08:00", end: "09:00" },
    "2026-12-09": { location: "Greer Park, Palo Alto", start: "07:30", end: "08:30" },
    "2026-12-11": { canceled: true },
    "2026-12-12": { canceled: true, title: "Extra game" },
  },
};
const at = instant => nextGame(fixture, new Date(instant));

test("an extra Thursday can start at 8 without replacing Friday", () => {
  assert.equal(gameOn(fixture, "2026-11-24"), null);
  const before = at("2026-11-26T15:59:00Z");
  assert.equal(before.date, "2026-11-26");
  assert.equal(before.notice, "Thanksgiving game");
  assert.equal(before.isDuringGame, false);
  assert.equal(at("2026-11-26T16:00:00Z").isDuringGame, true);
  assert.equal(at("2026-11-26T16:59:00Z").isDuringGame, true);
  const next = at("2026-11-26T17:00:00Z");
  assert.equal(next.date, "2026-11-27");
  assert.equal(next.start, "07:00");
  assert.equal(next.notice, "");
});
test("field and minute-level time changes are scoped to one game", () => {
  const wed = at("2026-12-09T15:15:00Z");
  assert.equal(wed.start, "07:30");
  assert.equal(wed.isDuringGame, false);
  assert.equal(wed.notice, "Field change");
  assert.equal(wed.location, "Greer Park, Palo Alto");
  assert.equal(at("2026-12-09T16:15:00Z").isDuringGame, true);
  const next = at("2026-12-09T16:30:00Z");
  assert.equal(next.location, fixture.location);
  assert.equal(next.date, "2026-12-14");
  assert.equal(next.start, "07:00");
});
test("canceled games are skipped, the notice expires, and arbitrary runs of cancellations work", () => {
  assert.equal(at("2026-12-11T15:00:00Z").notice, "Friday, December 11 game canceled");
  assert.equal(at("2026-12-12T16:00:00Z").notice, "");
  const paused = { ...fixture, exceptions: {} };
  for (let day = 1; day <= 30; day++) paused.exceptions["2027-04-" + String(day).padStart(2, "0")] = { canceled: true };
  assert.equal(nextGame(paused, new Date("2027-04-01T17:00:00Z")).date, "2027-05-03");
});
test("the homepage follows 7 a.m. Pacific around both daylight-saving boundaries", () => {
  for (const start of ["2027-03-12T15:00:00Z", "2027-03-15T14:00:00Z", "2027-11-05T14:00:00Z", "2027-11-08T15:00:00Z"]) {
    assert.equal(at(new Date(Date.parse(start) - 60000)).isDuringGame, false);
    assert.equal(at(start).isDuringGame, true);
    assert.equal(at(new Date(Date.parse(start) + 3600000)).isDuringGame, false);
  }
});
test("calendar recurrence IDs identify the original slot, and cancellations preserve event identity", () => {
  const feed = buildCalendar(fixture).replaceAll("\r\n ", "");
  const events = feed.match(/BEGIN:VEVENT[\s\S]*?END:VEVENT/g);
  assert.equal(events.length, 4);
  assert.match(events[0], /RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR/);
  assert.match(events[0], /EXDATE;TZID=America\/Los_Angeles:20261211T070000/);
  assert.match(events[1], /UID:game-2026-11-26@morningultimate.com/);
  assert.match(events[1], /DTSTART;TZID=America\/Los_Angeles:20261126T080000/);
  assert.match(events[2], /UID:regular-games@morningultimate.com/);
  assert.match(events[2], /RECURRENCE-ID;TZID=America\/Los_Angeles:20261209T070000/);
  assert.match(events[2], /DTSTART;TZID=America\/Los_Angeles:20261209T073000/);
  assert.match(events[3], /STATUS:CANCELLED/);
  const revised = buildCalendar({ ...fixture, updated: "2027-01-01T00:00:00Z" });
  const ids = text => text.match(/^UID:.+$/gm);
  assert.deepEqual(ids(revised), ids(feed));
});
test("the feed escapes text and folds long Unicode lines by UTF-8 octets", () => {
  const venue = "Field 🥏, " + "é".repeat(60) + "; north\nentrance \\ B";
  const feed = buildCalendar({ ...fixture, location: venue });
  assert.doesNotMatch(feed.replaceAll("\r\n", ""), /[\r\n]/);
  for (const line of feed.split("\r\n")) assert.ok(Buffer.byteLength(line) <= 75);
  assert.ok(feed.replaceAll("\r\n ", "").includes("Field 🥏\\, " + "é".repeat(60) + "\\; north\\nentrance \\\\ B"));
});
test("invalid dates and incomplete or inverted times are rejected before publication", () => {
  for (const [date, change] of [["2027-02-30", {}], ["2027-01-06", { start: "08:00" }], ["2027-01-06", { start: "08:00", end: "07:00" }]]) {
    assert.throws(() => buildCalendar({ ...fixture, exceptions: { [date]: change } }));
  }
});
