import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { nextGame } from "../assets/game-schedule.js";
import { weatherLine } from "../assets/game-weather.js";
import { buildWeather, temperatureFact } from "../scripts/build-weather.mjs";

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
const weather = buildWeather(schedule, archive, properties, now);

test("38°F uses rounded first pulls, preserves the original 38.3 and links the matching date", () => {
  const line = weatherLine(game, null, weather, now);
  assert.equal(line.href, "/almanac/?metric=firstPull&year=2019&date=2019-12-27#explore");
  assert.match(line.before, /might be 38°F/);
  assert.equal(line.link, "last start that cold");
  assert.match(line.after, /Dec\s27,\s2019/);
  assert.equal(archive.find(row => row[0] === "2019-12-27")[8], 38.3);
  assert.equal(temperatureFact(archive, date, 40).date, "2023-02-01");
});

test("provisional rows, missing temperatures, later dates, and game lows cannot set the comparison", () => {
  const row = (day, value, provisional) => [day, 31, 52, 0, 0, 50, 0, 1, value, 34, "", provisional];
  const rows = [...archive, row("2026-12-07", 36, 1), row("2026-12-09", null),
    row("2026-12-11", 48), row(date, 37), row("2026-12-16", 32)];
  assert.equal(temperatureFact(rows, date, 38).date, "2019-12-27");
  assert.equal(temperatureFact(rows, date, null), null);
  assert.equal(temperatureFact([], date, 38), null);
});

test("seasonal and record comparisons work in both directions and skip typical starts", () => {
  const fact = degrees => temperatureFact(archive, date, degrees);
  assert.equal(fact(34).link, "coldest first pull in the archive");
  assert.equal(fact(34).date, "2013-12-09");
  assert.equal(fact(35).link, "last start that cold");
  assert.equal(fact(42).link, "27 of 358 December starts");
  assert.equal(fact(52), null);
  assert.equal(fact(60).link, "5 of 358 December starts");
  assert.equal(fact(64).link, "warmest December start in the archive");
  assert.equal(fact(70).link, "last start that warm");
  assert.equal(fact(75).link, "warmest first pull in the archive");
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
