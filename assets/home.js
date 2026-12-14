import { clockLabel, nextGame } from "./game-schedule.js";
import { weatherLine } from "./game-weather.js";

let schedule;
let message;
let forecast;
let scheduleRequest;
let renderedGame = "";

function setWeatherLine(line) {
  const element = document.getElementById("weatherLine");
  element.classList.toggle("headline-line", !line.link);
  element.classList.toggle("weather-fact", !!line.link);
  if (!line.link) {
    element.textContent = line.text;
  } else {
    element.style.removeProperty("font-size");
    element.style.removeProperty("letter-spacing");
    const link = document.createElement(line.href ? "a" : "span");
    if (line.href) link.href = line.href;
    link.textContent = line.link.replace(/ (\S+)$/, "\u00a0$1");
    element.replaceChildren(line.before, link, line.after);
  }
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

function prefersAppleMaps() {
  const platform = navigator.userAgentData?.platform || navigator.platform || "";
  const userAgent = navigator.userAgent || "";
  return /Mac|iPhone|iPad|iPod/i.test(platform) || /iPhone|iPad|iPod|Macintosh/i.test(userAgent);
}

function renderGame(now = new Date()) {
  if (!schedule) return;
  const game = nextGame(schedule, now);
  const line = weatherLine(game, message, forecast, now.getTime());
  const key = JSON.stringify([game, schedule.updated, line]);
  if (key === renderedGame) return;
  renderedGame = key;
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
  setWeatherLine(line);
}

async function readLocal(path, previous) {
  try {
    const response = await fetch(path, { cache: "no-cache" });
    if (response.ok) return await response.json();
    if (response.status === 404) return null;
  } catch {
    // Keep valid local data through a transient error. Expiry is checked on every render.
  }
  return previous;
}

function loadSchedule() {
  if (scheduleRequest) return scheduleRequest;
  scheduleRequest = Promise.all([
    readLocal("/data/game-schedule.json", schedule),
    readLocal("/weather-message.json", message),
    readLocal("/data/game-weather.json", forecast),
  ]).then(([current, notice, weather]) => {
    schedule = current ?? schedule;
    message = notice;
    forecast = weather;
    if (schedule) renderGame();
    else fitHeadlineLines();
  }).finally(() => { scheduleRequest = null; });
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
