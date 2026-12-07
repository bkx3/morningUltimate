import { clockLabel, nextGame, timeZone } from "./game-schedule.js";

let schedule;
let scheduleRequest;
const weatherMessagePath = "weather-message.json";
let renderedGame = "";
let gameRevision = 0;

function setWeatherLine(text) {
  document.getElementById("weatherLine").textContent = text;
  fitHeadlineLines();
}

function fitHeadlineLines() {
  const lines = document.querySelectorAll(".headline-line");
  const minSize = 20;
  const maxSize = Math.min(window.innerWidth * 0.18, 154);

  lines.forEach((line) => {
    line.style.fontSize = `${maxSize}px`;
    line.style.letterSpacing = "0";
    let size = maxSize;

    while (line.scrollWidth > line.clientWidth && size > minSize) {
      size -= 1;
      line.style.fontSize = `${size}px`;
    }

    const remainingWidth = Math.max(line.clientWidth - line.scrollWidth, 0);
    const characterGaps = Math.max(line.textContent.trim().length - 1, 1);
    line.style.letterSpacing = `${remainingWidth / characterGaps}px`;
  });
}

window.addEventListener("resize", fitHeadlineLines);
function gameHourForecast(hourly, dateKey, hour) {
  const hourText = `${dateKey}T${String(hour).padStart(2, "0")}:00`;
  const index = hourly.time.indexOf(hourText);
  if (index < 0) return null;
  return {
    temperature: hourly.temperature_2m?.[index],
    precipitationProbability: hourly.precipitation_probability?.[index],
    weatherCode: hourly.weather_code?.[index],
    windSpeed: hourly.wind_speed_10m?.[index],
  };
}

function chooseWeatherLine(hourly, dateKey) {
  const seven = gameHourForecast(hourly, dateKey, 7);
  const eight = gameHourForecast(hourly, dateKey, 8);
  const gameWindow = [seven, eight].filter(Boolean);
  if (!gameWindow.length) return "rain or shine";

  const codes = gameWindow.map((hour) => hour.weatherCode);
  const maxPrecipitationProbability = Math.max(
    ...gameWindow.map((hour) => hour.precipitationProbability ?? 0)
  );
  const maxWindSpeed = Math.max(...gameWindow.map((hour) => hour.windSpeed ?? 0));

  if (codes.some((code) => [61, 63, 65, 66, 67, 80, 81, 82].includes(code))) {
    return "even if it's raining!";
  }

  if (
    codes.some((code) => [51, 53, 55, 56, 57].includes(code)) ||
    maxPrecipitationProbability >= 35
  ) {
    return "even if it's drizzling!";
  }

  if (maxWindSpeed >= 15) {
    return "even if it's windy!";
  }

  if (codes.some((code) => [45, 48].includes(code))) {
    return "even if it's foggy!";
  }

  if (seven?.temperature < 50) {
    return "even if it's cold!";
  }

  return "rain or shine";
}

async function activeWeatherMessage() {
  try {
    const response = await fetch(`${weatherMessagePath}?t=${Date.now()}`, {
      cache: "no-store",
    });
    if (!response.ok) return null;
    const message = await response.json();
    const text = typeof message.text === "string" ? message.text.trim() : "";
    const expiresAt = Date.parse(message.expiresAt);

    if (!text || !Number.isFinite(expiresAt) || Date.now() >= expiresAt) {
      return null;
    }

    return text;
  } catch {
    return null;
  }
}

async function updateWeatherLine(nextGame, fallbackWeatherLine, revision) {
  // A late response for the previous game must not overwrite the current headline.
  const show = (text) => {
    if (revision === gameRevision) setWeatherLine(text);
  };
  const message = await activeWeatherMessage();

  if (message) {
    show(message);
    return;
  }

  if (nextGame.isDuringGame) {
    show(fallbackWeatherLine);
    return;
  }

  const params = new URLSearchParams({
    latitude: String(schedule.coordinates[0]),
    longitude: String(schedule.coordinates[1]),
    hourly: "temperature_2m,precipitation_probability,weather_code,wind_speed_10m",
    temperature_unit: "fahrenheit",
    wind_speed_unit: "mph",
    timezone: timeZone,
    forecast_days: "7",
  });

  try {
    const response = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`);
    if (!response.ok) throw new Error("Forecast unavailable");
    const forecast = await response.json();
    show(chooseWeatherLine(forecast.hourly, nextGame.date));
  } catch {
    show(fallbackWeatherLine);
  }
}

function prefersAppleMaps() {
  const platform = navigator.userAgentData?.platform || navigator.platform || "";
  const userAgent = navigator.userAgent || "";
  return /Mac|iPhone|iPad|iPod/i.test(platform) || /iPhone|iPad|iPod|Macintosh/i.test(userAgent);
}

function renderGame(now = new Date()) {
  if (!schedule) return;
  const game = nextGame(schedule, now);
  const key = JSON.stringify([game, schedule.updated]);
  if (key === renderedGame) return;
  renderedGame = key;
  const revision = ++gameRevision;
  const fallback = game.isDuringGame ? "AND IT'S GREAT" : "rain or shine";
  const title = game.isDuringGame ? "WE'RE PLAYING RIGHT NOW" : game.label;
  document.getElementById("nextGame").textContent = title;
  const time = document.getElementById("specialTime");
  time.hidden = !game.retimed;
  time.textContent = game.retimed ? `This game runs from ${clockLabel(game.start)} to ${clockLabel(game.end)} Pacific.` : "";
  document.getElementById("fieldName").textContent = game.location;
  const query = encodeURIComponent(game.location);
  const coordinates = schedule.coordinates.join(",");
  const apple = game.moved ? "https://maps.apple.com/?q=" + query
    : `https://maps.apple.com/?ll=${coordinates}&q=Morning%20Ultimate%20Palo%20Alto`;
  const google = "https://www.google.com/maps/search/?api=1&query=" + (game.moved ? query : encodeURIComponent(coordinates));
  for (const link of document.querySelectorAll(".directions-link")) {
    link.href = prefersAppleMaps() ? apple : google;
  }
  setWeatherLine(game.notice || fallback);
  if (!game.notice) void updateWeatherLine(game, fallback, revision);
}

function loadSchedule() {
  if (scheduleRequest) return scheduleRequest;
  scheduleRequest = fetch("/data/game-schedule.json", { cache: "no-cache" })
    .then(async response => {
      if (!response.ok) throw Error("Schedule unavailable");
      schedule = await response.json();
      renderGame();
    })
    .catch(() => { if (!schedule) fitHeadlineLines(); })
    .finally(() => { scheduleRequest = null; });
  return scheduleRequest;
}

function refreshAtMinuteBoundary() {
  if (document.visibilityState !== "hidden") {
    renderGame();
    void loadSchedule();
  }
  window.setTimeout(refreshAtMinuteBoundary, 60000 - (Date.now() % 60000));
}
refreshAtMinuteBoundary();
window.addEventListener("pageshow", loadSchedule);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") { renderGame(); void loadSchedule(); }
});
