import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { comparableGame, comparisonWindow, recentStarts } from "./recent-starts.mjs";
import { freshForecast } from "../assets/game-weather.js";

const dayMs = 86400000;
const dateLabel = options => new Intl.DateTimeFormat("en-US", { ...options, timeZone: "UTC" });
const fullDate = dateLabel({ month: "long", day: "numeric", year: "numeric" });
const monthName = dateLabel({ month: "long" });
const weekday = dateLabel({ weekday: "long" });
const rounded = row => Math.round(row[8]);

// Keep late estimates separate from the finalized record holders. They can rule out
// a streak or tell us what changed since the last game, but never set a record.
export function temperatureFact(rows, date, temperature, pending = []) {
  if (!Number.isFinite(temperature)) return null;
  const history = rows.filter(row => row[0] < date && !row[11] && Number.isFinite(row[8]));
  const degrees = Math.round(temperature);
  const when = new Date(date);
  const firstPull = `It might be ${degrees}°F at first\u00a0pull`;
  const lastGame = history.at(-1);
  const previous = pending.at(-1) ?? (lastGame && {
    date: lastGame[0], temperature: lastGame[8], linked: true,
  });
  let swing = null;
  if (Number.isFinite(previous?.temperature) && when - Date.parse(previous.date) < 7 * dayMs) {
    const change = degrees - Math.round(previous.temperature);
    if (Math.abs(change) >= 10) {
      const day = weekday.format(new Date(previous.date));
      swing = {
        date: previous.linked ? previous.date : null, before: `${firstPull}, `,
        link: `${Math.abs(change)}° ${change < 0 ? "colder" : "warmer"} than ${day}’s game`, after: "!",
      };
    }
  }

  if (history.length < 365) return swing;
  const year = Number(date.slice(0, 4));
  const thisYear = history.filter(row => row[0].startsWith(String(year)));
  const lastYear = history.filter(row => row[0].startsWith(String(year - 1)));
  const month = history.filter(row => row[0].slice(5, 7) === date.slice(5, 7));
  const monthLabel = monthName.format(when);
  const gameFact = (row, link) => ({
    date: row[0], before: `${degrees}°F at first\u00a0pull? That might be our `, link, after: ".",
  });

  for (const cold of [true, false]) {
    const adjective = cold ? "cold" : "warm";
    const matches = value => cold ? value <= degrees : value >= degrees;
    const extreme = sample => sample.reduce((a, b) => (cold ? b[8] < a[8] : b[8] > a[8]) ? b : a);
    const extremes = history.filter(row => matches(rounded(row)));
    const seasonal = month.filter(row => matches(rounded(row)));
    const rare = extremes.length <= history.length * 0.05;
    const unusualMonth = month.length >= 100 && seasonal.length <= month.length * 0.10;
    if (!rare && !unusualMonth) continue;
    const clear = game => Number.isFinite(game.temperature) && !matches(Math.round(game.temperature));
    const uninterrupted = pending.every(clear);
    const last = extremes.at(-1);
    if (!last && uninterrupted) {
      return gameFact(extreme(history), `${adjective}est game on record`);
    }
    if (swing) return swing;
    if (rare && last && uninterrupted && when - Date.parse(last[0]) >= 365 * dayMs) {
      const stamp = fullDate.format(new Date(last[0])).replace(", ", ",\u00a0");
      return gameFact(last, `${adjective}est game since ${stamp}`);
    }
    // The preceding calendar year can still be complete when recent readings are missing.
    if (lastYear.length >= 75 && lastYear[0][0] <= `${year - 1}-01-03` &&
        lastYear.at(-1)[0] >= `${year - 1}-12-29` &&
        !rows.some(row => row[0].startsWith(String(year - 1)) && (row[11] || !Number.isFinite(row[8]))) &&
        !lastYear.some(row => matches(rounded(row)))) {
      const label = date.slice(5) <= "01-03" ? `in ${year - 1}` : "last year";
      return {
        date: extreme(lastYear)[0], before: `${firstPull}. That’s `,
        link: `${adjective}er than any game we played ${label}`, after: ".",
      };
    }
    if (thisYear.length >= 12 && thisYear[0][0] <= `${year}-01-03` && uninterrupted &&
        !thisYear.some(row => matches(rounded(row)))) {
      return gameFact(extreme(thisYear), `${adjective}est game so far in ${year}`);
    }
    if (!unusualMonth) continue;
    if (!seasonal.length && pending.filter(game => game.date.slice(5, 7) === date.slice(5, 7)).every(clear)) {
      return gameFact(extreme(month), `${adjective}est ${monthLabel} game on record`);
    }
    if (seasonal.length) {
      return {
        date: seasonal.at(-1)[0], before: `${firstPull}. Only `,
        link: `${seasonal.length} of our ${month.length} ${monthLabel} games`,
        after: ` started that ${adjective} or\u00a0${adjective}er.`,
      };
    }
  }
  return swing;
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

export function buildWeather(schedule, rows, properties, now = Date.now(), starts = {}) {
  const { updateTime: issuedAt, periods } = properties;
  if (!freshForecast(issuedAt, now)) throw Error("Stale NWS forecast");
  const games = {};
  for (const seven of periods) {
    if (!/^\d{4}-\d{2}-\d{2}T07:00:00-0[78]:00$/.test(seven.startTime) || Date.parse(seven.startTime) <= now) continue;
    const date = seven.startTime.slice(0, 10);
    if (!comparableGame(schedule, date)) continue;
    const eight = periods.find(p => p.startTime === seven.endTime);
    const hours = [seven, eight].filter(Boolean);
    if (seven.temperatureUnit !== "F" || !Number.isFinite(seven.temperature)) continue;
    const temperature = seven.temperature;
    const aside = ordinaryAside(hours);
    const pending = comparisonWindow(schedule, rows, date, starts);
    const fact = temperatureFact(rows, date, temperature, pending);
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
  const now = Date.now();
  const starts = await recentStarts(rows, now).catch(error => {
    console.warn("Skipping comparisons that need recent games:", error.message);
    return {};
  });
  const weather = buildWeather(schedule, rows, (await response.json()).properties, now, starts);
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
