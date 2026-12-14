import { gameOn, timeZone } from "../assets/game-schedule.js";

const pacific = new Intl.DateTimeFormat("sv-SE", { timeZone, dateStyle: "short", timeStyle: "short" });
const shift = (date, days) => new Date(Date.parse(date) + days * 86400000).toISOString().slice(0, 10);

export function comparableGame(schedule, date) {
  const game = gameOn(schedule, date);
  return game && !game.canceled && game.start === "07:00" && game.end === "08:00" &&
    game.location === schedule.location;
}

// Cover the gap after the last finalized first pull. Never append these estimates to the Almanac.
export async function recentStarts(rows, now = Date.now(), request = fetch) {
  const [today, clock] = pacific.format(now).split(" ");
  const end = clock < "08:00" ? shift(today, -1) : today;
  const last = rows.findLast(row => !row[11] && Number.isFinite(row[8]));
  if (!last || last[0] >= end) return {};
  const params = new URLSearchParams({
    latitude: "37.4229218", longitude: "-122.1435578", timezone: timeZone,
    start_date: shift(last[0], 1), end_date: end, hourly: "temperature_2m",
    temperature_unit: "fahrenheit", models: "era5,ecmwf_ifs",
  });
  const response = await request(`https://archive-api.open-meteo.com/v1/archive?${params}`, {
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw Error(`Recent starts unavailable (${response.status})`);
  const { timezone, hourly, hourly_units: units } = await response.json();
  if (timezone !== timeZone || units.temperature_2m_era5 !== "°F" ||
      units.temperature_2m_ecmwf_ifs !== "°F") throw Error("Unexpected historical weather units or timezone");
  const starts = {};
  hourly.time.forEach((time, i) => {
    if (!time.endsWith("T07:00") || time.slice(0, 10) > end) return;
    const temperature = hourly.temperature_2m_era5[i] ?? hourly.temperature_2m_ecmwf_ifs[i];
    if (Number.isFinite(temperature)) starts[time.slice(0, 10)] = temperature;
  });
  return starts;
}

// Keep missing games in sequence. A gap must not turn an older game into "last Wednesday".
export function comparisonWindow(schedule, rows, date, starts) {
  const last = rows.findLast(row => row[0] < date && !row[11] && Number.isFinite(row[8]));
  if (!last) return [];
  const pending = [];
  for (let day = shift(last[0], 1); day < date; day = shift(day, 1)) {
    if (!comparableGame(schedule, day)) continue;
    const entry = rows.findLast(row => row[0] === day);
    pending.push({ date: day, temperature: starts[day] ?? entry?.[8], linked: !!entry });
  }
  return pending;
}
