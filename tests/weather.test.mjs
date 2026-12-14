import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { nextGame } from "../assets/game-schedule.js";
import { weatherLine } from "../assets/game-weather.js";
import { buildWeather, temperatureFact } from "../scripts/build-weather.mjs";
import { comparisonWindow, recentStarts } from "../scripts/recent-starts.mjs";

const read = async path => JSON.parse(await readFile(new URL("../" + path, import.meta.url), "utf8"));
const archive = await read("almanac/games.json");
const schedule = {
  firstDate: "2026-01-01", weekdays: [1, 3, 5], start: "07:00", end: "08:00",
  location: "Mayfield", exceptions: {},
};
const date = "2026-12-14";
const now = Date.parse("2026-12-13T21:00:00-08:00");
const game = nextGame(schedule, new Date(now));
const hour = (day, temperature, start = 7) => ({
  startTime: day + "T0" + start + ":00:00-08:00",
  endTime: day + "T0" + (start + 1) + ":00:00-08:00",
  temperature, temperatureUnit: "F", windSpeed: "1 mph", shortForecast: "Sunny",
});
const properties = { updateTime: new Date(now).toISOString(), periods: [hour(date, 38), hour(date, 48, 8)] };
const starts = { "2026-12-07": 42.1, "2026-12-09": 43.7, "2026-12-11": 46.9 };
const weather = buildWeather(schedule, archive, properties, now, starts);

test("38°F uses rounded first pulls, preserves the original 38.3 and links the matching date", () => {
  const line = weatherLine(game, null, weather, now);
  assert.equal(line.href, "/almanac/?metric=firstPull&year=2019&date=2019-12-27#explore");
  assert.match(line.before, /38°F at first\spull.*might be our/);
  assert.match(line.link, /coldest game since December\s27,\s2019/);
  assert.equal(line.after, ".");
  assert.equal(archive.find(row => row[0] === "2019-12-27")[8], 38.3);
  assert.equal(temperatureFact(archive, date, 40).date, "2023-02-01");
});

test("provisional rows, missing temperatures, later dates, and game lows cannot set the comparison", () => {
  const row = (day, value, provisional) => [day, 31, 52, 0, 0, 50, 0, 1, value, 34, "", provisional];
  const rows = [...archive, row("2026-12-07", 36, 1), row("2026-12-09", null),
    row("2026-12-11", 47), row(date, 37), row("2026-12-16", 32)];
  assert.equal(temperatureFact(rows, date, 38).date, "2019-12-27");
  assert.equal(temperatureFact(rows, date, null), null);
  assert.equal(temperatureFact([], date, 38), null);
});

test("seasonal and record comparisons work in both directions and skip typical starts", () => {
  const fact = degrees => temperatureFact(archive, date, degrees);
  assert.equal(fact(34).link, "coldest game on record");
  assert.equal(fact(34).date, "2013-12-09");
  assert.match(fact(35).link, /coldest game since December/);
  assert.equal(fact(42).link, "27 of our 358 December games");
  assert.equal(fact(52), null);
  assert.equal(fact(60).link, "5 of our 358 December games");
  assert.equal(fact(64).link, "warmest December game on record");
  assert.match(fact(70).link, /warmest game since September/);
  assert.equal(fact(75).link, "warmest game on record");
});

test("schedule notices outrank expiring messages, which outrank facts until the game begins", () => {
  const notice = { text: "Holiday game", expiresAt: new Date(now + 60000).toISOString() };
  assert.equal(weatherLine({ ...game, notice: "Field change" }, notice, weather, now).text, "Field change");
  assert.equal(weatherLine(game, notice, weather, now).text, "Holiday game");
  assert.ok(weatherLine(game, notice, weather, now + 60000).href);
  const start = Date.parse(date + "T07:00:00-08:00");
  assert.equal(weatherLine(nextGame(schedule, new Date(start)), notice, weather, start).text, "AND IT'S GREAT");
  assert.equal(weatherLine(nextGame(schedule, new Date(start + 3600000)), notice, weather, start + 3600000).text, "rain or shine");
  assert.equal(weatherLine(game, null, weather, now + 30 * 3600000).text, "rain or shine");
  assert.equal(weatherLine(game, null, null, now).text, "rain or shine");
});

test("a changed schedule, bad units, or stale feed cannot create an incorrect comparison", () => {
  const build = (changes, periods = properties.periods) => buildWeather(
    { ...schedule, exceptions: { [date]: changes } }, archive, { ...properties, periods }, now);
  for (const changes of [{ canceled: true }, { start: "08:00", end: "09:00" }, { location: "Other" }]) {
    assert.throws(() => build(changes), /No upcoming/);
  }
  assert.throws(() => build({}, [{ ...hour(date, 38), temperatureUnit: "C" }]), /No upcoming/);
  assert.throws(() => buildWeather(schedule, archive, properties, now + 31 * 3600000), /Stale/);
  const summer = { ...hour("2027-06-02", 61), startTime: "2027-06-02T07:00:00-07:00" };
  assert.equal(build({}, [summer]).games["2027-06-02"].temperature, 61);
});

test("ordinary starts retain the weather aside, including changes by 8 a.m.", () => {
  for (const [temperature, eight, aside] of [
    [52, {}, "rain or shine"], [48, {}, "even if it's cold!"],
    [52, { shortForecast: "Patchy Fog" }, "even if it's foggy!"],
    [52, { windSpeed: "10 to 15 mph" }, "even if it's windy!"],
    [52, { probabilityOfPrecipitation: { value: 35 } }, "even if it's drizzling!"],
    [52, { shortForecast: "Rain Showers" }, "even if it's raining!"],
  ]) {
    const periods = [hour(date, temperature), { ...hour(date, 54, 8), ...eight }];
    const data = buildWeather(schedule, archive, { ...properties, periods }, now);
    assert.deepEqual(weatherLine(game, null, data, now), { text: aside });
  }
});

test("we talk about our games, with the right reference for each comparison", () => {
  const line = temperatureFact(archive, date, 40, comparisonWindow(schedule, archive, date, starts));
  assert.equal(line.date, "2023-02-01");
  assert.match(line.link, /coldest game since February 1,\s2023/);
  const earlySummer = temperatureFact(archive, "2026-07-01", 66);
  assert.equal(earlySummer.link, "warmest game so far in 2026");
  assert.ok(earlySummer.date.startsWith("2026-"));
  // A missing or equally cold recent game prevents a claim about an uninterrupted stretch.
  for (const temperature of [undefined, 40, 39]) {
    const recent = [{ date: "2026-12-11", temperature }];
    const fact = temperatureFact(archive, date, 40, recent);
    assert.equal(fact.link, "colder than any game we played last year");
    assert.equal(fact.date, "2025-01-27");
    assert.doesNotMatch(temperatureFact(archive, date, 41, recent).link, /last year/);
  }
  for (let t = 30; t < 80; t++) {
    const fact = temperatureFact(archive, date, t);
    if (!fact) continue;
    const text = fact.before + fact.link + fact.after;
    assert.doesNotMatch(text, /archive/i);
    assert.match(text, /might/);
    assert.match(text, /\b(our|we)\b/);
  }
});

test("big swings use the previous first pull, link only published games and work both ways", () => {
  const friday = "2026-12-11";
  const ref = [...archive, [friday, 32, 67, 1, 1, 30, 0, 1, 60.3]];
  const dropped = temperatureFact(ref, date, 40);
  assert.equal(dropped.date, friday);
  assert.equal(dropped.link, "20° colder than Friday’s game");
  assert.equal(dropped.after, "!");
  const periods = [hour(friday, 60)];
  const result = buildWeather(schedule, archive, { updateTime: "2026-12-10T22:00Z", periods }, Date.parse("2026-12-10T23:00Z"),
    { "2026-12-09": 40.1 });
  const line = weatherLine({ ...game, date: friday }, null, result, Date.parse("2026-12-10T23:00Z"));
  assert.equal(line.link, "20° warmer than Wednesday’s game");
  assert.equal(line.href, null);
  assert.equal(temperatureFact(ref, date, 50).link, "10° colder than Friday’s game");
  assert.equal(temperatureFact(ref, date, 51), null);
  assert.equal(temperatureFact(ref, date, 34).link, "coldest game on record");
  assert.equal(temperatureFact(ref, "2026-12-18", 50), null);
});

test("compare the latest eligible game only, never a future forecast or an earlier game across missing data", () => {
  const data = { ...starts, "2026-12-09": 60, "2026-12-11": 34 };
  for (const change of [{ canceled: true }, { start: "08:00", end: "09:00" }, { location: "Other" }]) {
    const edited = { ...schedule, exceptions: { "2026-12-11": change } };
    const pending = comparisonWindow(edited, archive, date, data);
    assert.equal(temperatureFact(archive, date, 40, pending).link, "20° colder than Wednesday’s game");
  }
  const missing = comparisonWindow(schedule, archive, date, { "2026-12-09": 60 });
  assert.equal(temperatureFact(archive, date, 48, missing), null);
  const periods = [hour(date, 60), hour("2026-12-16", 48)];
  const forecast = buildWeather(schedule, archive, { ...properties, periods }, now, starts);
  assert.equal(forecast.games["2026-12-16"].fact, undefined);
});

test("recent first pulls require Pacific 7 a.m. and a completed window, preferring ERA5 to IFS", async () => {
  const request = async url => {
    assert.equal(new URL(url).searchParams.get("end_date"), "2026-12-13");
    return { ok: true, json: async () => ({
      timezone: "America/Los_Angeles",
      hourly_units: { temperature_2m_era5: "°F", temperature_2m_ecmwf_ifs: "°F" },
      hourly: {
        time: ["2026-12-09T07:00", "2026-12-11T07:00", "2026-12-11T08:00", "2026-12-14T07:00"],
        temperature_2m_era5: [42, null, 60, 53],
        temperature_2m_ecmwf_ifs: [41, 45, 62, 51],
      },
    }) };
  };
  const during = Date.parse("2026-12-14T07:55:00-08:00");
  assert.deepEqual(await recentStarts(archive, during, request), { "2026-12-09": 42, "2026-12-11": 45 });
});
