import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { gameOn, regularDay, timeZone } from "../assets/game-schedule.js";

const root = new URL("../", import.meta.url);
const weekdayNames = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];

function validDate(value) {
  const date = new Date(value + "T12:00:00Z");
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}
function checkTimes(start, end) {
  const time = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
  if (!time.test(start) || !time.test(end) || end <= start) throw Error("Supply a start and a later end as HH:MM Pacific");
}
function validate(s) {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(s.updated) || !Number.isFinite(Date.parse(s.updated))) throw Error("Invalid UTC update timestamp");
  if (!s.weekdays?.length || !s.weekdays.every(n => Number.isInteger(n) && n >= 0 && n <= 6)) throw Error("Invalid weekdays");
  if (!validDate(s.firstDate) || !regularDay(s, s.firstDate)) throw Error("firstDate must be a regular game");
  if (!s.location?.trim() || !Array.isArray(s.coordinates) || s.coordinates.length !== 2 || !s.coordinates.every(Number.isFinite)) throw Error("Invalid default field");
  checkTimes(s.start, s.end);
  for (const [date, change] of Object.entries(s.exceptions)) {
    if (!validDate(date) || date < s.firstDate) throw Error("Invalid exception date " + date);
    if (!change || typeof change !== "object" || Array.isArray(change)) throw Error("Invalid exception for " + date);
    for (const key of Object.keys(change)) {
      if (!["start", "end", "location", "title", "canceled"].includes(key)) throw Error("Unknown exception field " + key);
    }
    if ("start" in change || "end" in change) checkTimes(change.start, change.end);
    for (const key of ["location", "title"]) {
      if (key in change && (typeof change[key] !== "string" || !change[key].trim())) throw Error("Empty or invalid " + key);
    }
    if ("canceled" in change && typeof change.canceled !== "boolean") throw Error("canceled must be true or false");
  }
}

function escapeText(value) {
  return value.replaceAll("\\", "\\\\").replace(/\r\n|\r|\n/g, "\\n").replaceAll(",", "\\,").replaceAll(";", "\\;");
}
// RFC 5545 limits each physical line to 75 octets including the continuation space.
function fold(line) {
  const parts = [];
  let part = "", bytes = 0;
  for (const character of line) {
    const size = Buffer.byteLength(character);
    if (bytes + size > 75) { parts.push(part); part = " "; bytes = 1; }
    part += character;
    bytes += size;
  }
  return [...parts, part].join("\r\n");
}
function local(property, date, time) {
  return `${property};TZID=${timeZone}:${date.replaceAll("-", "")}T${time.replace(":", "")}00`;
}

export function buildCalendar(s) {
  validate(s);
  const stamp = s.updated.replace(/[-:]/g, "");
  const sequence = (Date.parse(s.updated) - Date.UTC(2000, 0, 1)) / 1000;
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Morning Ultimate//Game Schedule//EN",
    "CALSCALE:GREGORIAN", "NAME:Morning Ultimate", "X-WR-CALNAME:Morning Ultimate",
    "BEGIN:VTIMEZONE", "TZID:" + timeZone,
    "BEGIN:DAYLIGHT", "DTSTART:20070311T020000", "TZOFFSETFROM:-0800", "TZOFFSETTO:-0700",
    "TZNAME:PDT", "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU", "END:DAYLIGHT",
    "BEGIN:STANDARD", "DTSTART:20071104T020000", "TZOFFSETFROM:-0700", "TZOFFSETTO:-0800",
    "TZNAME:PST", "RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU", "END:STANDARD", "END:VTIMEZONE",
  ];
  const series = "regular-games@morningultimate.com";
  function event(uid, game, properties) {
    lines.push("BEGIN:VEVENT", "UID:" + uid, "DTSTAMP:" + stamp, "SEQUENCE:" + sequence,
      local("DTSTART", game.date, game.start), local("DTEND", game.date, game.end),
      "SUMMARY:" + escapeText(game.title ? "Morning Ultimate · " + game.title : "Morning Ultimate"),
      "LOCATION:" + escapeText(game.location), "URL:https://morningultimate.com/",
      ...properties, "END:VEVENT");
  }
  const recurrence = ["RRULE:FREQ=WEEKLY;BYDAY=" + s.weekdays.map(n => weekdayNames[n]).join(",")];
  const dates = Object.keys(s.exceptions).sort();
  for (const date of dates) {
    if (regularDay(s, date) && s.exceptions[date].canceled) recurrence.push(local("EXDATE", date, s.start));
  }
  event(series, { date: s.firstDate, ...s }, recurrence);
  for (const date of dates) {
    const game = gameOn(s, date);
    if (game.extra) {
      event("game-" + date + "@morningultimate.com", game, game.canceled ? ["STATUS:CANCELLED"] : []);
    } else if (!game.canceled) {
      event(series, game, [local("RECURRENCE-ID", date, s.start)]);
    }
  }
  return [...lines, "END:VCALENDAR"].map(fold).join("\r\n") + "\r\n";
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const target = new URL("games.ics", root);
  const schedule = JSON.parse(await readFile(new URL("data/game-schedule.json", root), "utf8"));
  const calendar = buildCalendar(schedule);
  if (process.argv.includes("--check")) {
    if (await readFile(target, "utf8") !== calendar) throw Error("Rebuild games.ics with node scripts/build-calendar.mjs");
  } else {
    await writeFile(target, calendar);
  }
}
