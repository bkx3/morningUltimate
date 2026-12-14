import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { gameOn } from "../assets/game-schedule.js";
import { freshForecast } from "../assets/game-weather.js";

const dayMs = 86400000;
const formatDate = new Intl.DateTimeFormat("en-US", {
  month: "short", day: "numeric", year: "numeric", timeZone: "UTC",
});
const formatMonth = new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" });

// Use the Almanac's displayed first-pull precision, never the game's low or the daily low.
// Rows are chronological. Column 11 marks provisional weather, excluded from records.
export function temperatureFact(rows, date, temperature) {
  if (!Number.isFinite(temperature)) return null;
  const history = rows.filter(row => row[0] < date && !row[11] && Number.isFinite(row[8]));
  if (history.length < 365) return null;
  const degrees = Math.round(temperature);
  const month = history.filter(row => row[0].slice(5, 7) === date.slice(5, 7));
  const when = new Date(date);
  for (const cold of [true, false]) {
    const matches = row => cold ? Math.round(row[8]) <= degrees : Math.round(row[8]) >= degrees;
    const extremes = history.filter(matches);
    const last = extremes.at(-1);
    const adjective = cold ? "cold" : "warm";
    const recordFact = (sample, description) => {
      const record = sample.reduce((a, b) => (cold ? b[8] < a[8] : b[8] > a[8]) ? b : a);
      return {
        date: record[0], before: `At ${degrees}°F, this might be the `,
        link: `${adjective}est ${description} in the archive`, after: ".",
      };
    };
    if (!last) return recordFact(history, "first pull");
    // The archive can lag the schedule. Never imply coverage through yesterday.
    if (extremes.length <= history.length * 0.05 && when - Date.parse(last[0]) >= 365 * dayMs) {
      const stamp = formatDate.format(new Date(last[0])).replaceAll(" ", "\u00a0");
      return {
        date: last[0], before: `It might be ${degrees}°F at first\u00a0pull. The archive’s `,
        link: `last start that ${adjective}`, after: ` was ${stamp}.`,
      };
    }
    const seasonal = month.filter(matches);
    if (month.length >= 100 && seasonal.length <= month.length * 0.10) {
      if (!seasonal.length) return recordFact(month, `${formatMonth.format(when)} start`);
      return {
        date: seasonal.at(-1)[0], before: `It might be ${degrees}°F at first\u00a0pull. Only `,
        link: `${seasonal.length} of ${month.length} ${formatMonth.format(when)} starts`,
        after: ` in the archive ${seasonal.length === 1 ? "was" : "were"} that ${adjective} or\u00a0${adjective}er.`,
      };
    }
  }
  return null;
}

function ordinaryAside(hours) {
  const conditions = hours.map(p => p.shortForecast).join(" ");
  if (/rain|showers|thunderstorms/i.test(conditions)) return "even if it's raining!";
  if (/drizzle/i.test(conditions) || hours.some(p => p.probabilityOfPrecipitation?.value >= 35)) {
    return "even if it's drizzling!";
  }
  if (hours.some(p => p.windSpeed?.match(/\d+/g)?.some(speed => Number(speed) >= 15))) {
    return "even if it's windy!";
  }
  if (/fog/i.test(conditions)) return "even if it's foggy!";
  return hours[0].temperature < 50 ? "even if it's cold!" : "rain or shine";
}

export function buildWeather(schedule, rows, properties, now = Date.now()) {
  const { updateTime: issuedAt, periods } = properties;
  if (!freshForecast(issuedAt, now)) throw Error("Stale NWS forecast");
  const games = {};
  for (const seven of periods) {
    if (!/^\d{4}-\d{2}-\d{2}T07:00:00-0[78]:00$/.test(seven.startTime) || Date.parse(seven.startTime) <= now) continue;
    const date = seven.startTime.slice(0, 10);
    const game = gameOn(schedule, date);
    if (!game || game.canceled || game.start !== "07:00" || game.end !== "08:00" ||
        game.location !== schedule.location) continue;
    const eight = periods.find(p => p.startTime === seven.endTime);
    const hours = [seven, eight].filter(Boolean);
    if (seven.temperatureUnit !== "F" || !Number.isFinite(seven.temperature)) continue;
    const temperature = seven.temperature;
    const aside = ordinaryAside(hours);
    const fact = temperatureFact(rows, date, temperature);
    games[date] = { temperature, aside, ...(fact && { fact }) };
  }
  if (!Object.keys(games).length) throw Error("No upcoming Mayfield starts in the NWS forecast");
  return { issuedAt, games };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = new URL("../", import.meta.url);
  const read = async path => JSON.parse(await readFile(new URL(path, root), "utf8"));
  const schedule = await read("data/game-schedule.json");
  const rows = await read("almanac/games.json");
  // NWS /points/37.4231,-122.1435 resolves Mayfield to this hourly forecast grid.
  const response = await fetch("https://api.weather.gov/gridpoints/MTR/91,88/forecast/hourly", {
    headers: { "User-Agent": "MorningUltimate (https://morningultimate.com/)" },
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw Error(`NWS forecast unavailable (${response.status})`);
  const weather = buildWeather(schedule, rows, (await response.json()).properties);
  const target = "data/game-weather.json";
  const current = await read(target).catch(error => {
    if (error.code !== "ENOENT") throw error;
  });
  const age = Date.now() - Date.parse(current?.issuedAt);
  if (Date.parse(weather.issuedAt) < Date.parse(current?.issuedAt)) {
    throw Error("NWS returned an older forecast than the published snapshot");
  }
  // Skip a timestamp-only commit if the current data will still be fresh at the next check.
  if (age < 12 * 3600000 && JSON.stringify(current.games) === JSON.stringify(weather.games)) {
    console.log("Forecast unchanged");
  } else {
    const json = JSON.stringify(weather, null, 2) + "\n";
    await writeFile(new URL(target, root), json);
    console.log(json);
  }
}
