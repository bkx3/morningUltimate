export const timeZone = "America/Los_Angeles";
const pacificClock = new Intl.DateTimeFormat("en-US", {
  timeZone, year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
const dateFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC", weekday: "long", month: "long", day: "numeric",
});

export function regularDay(schedule, date) {
  return schedule.weekdays.includes(new Date(date + "T12:00:00Z").getUTCDay());
}

export function gameOn(schedule, date) {
  const change = schedule.exceptions[date];
  if (date < schedule.firstDate || (!change && !regularDay(schedule, date))) return null;
  return {
    date, start: change?.start ?? schedule.start, end: change?.end ?? schedule.end,
    location: change?.location ?? schedule.location, canceled: change?.canceled === true,
    title: change?.title || "", extra: !regularDay(schedule, date),
  };
}

export function nextGame(schedule, now = new Date()) {
  const parts = Object.fromEntries(pacificClock.formatToParts(now).map(p => [p.type, p.value]));
  const today = `${parts.year}-${parts.month}-${parts.day}`;
  const clock = `${parts.hour}:${parts.minute}`;
  const cursor = new Date((today < schedule.firstDate ? schedule.firstDate : today) + "T12:00:00Z");
  let cancellation = "";
  for (;; cursor.setUTCDate(cursor.getUTCDate() + 1)) {
    const date = cursor.toISOString().slice(0, 10);
    const game = gameOn(schedule, date);
    if (!game || (date === today && clock >= game.end)) continue;
    const label = dateFormat.format(cursor);
    if (game.canceled) {
      cancellation ||= `${label} game canceled`;
      continue;
    }
    const moved = game.location !== schedule.location;
    const retimed = game.start !== schedule.start || game.end !== schedule.end;
    const notice = cancellation || game.title || (moved ? "Field change" : retimed ? "New game time" : game.extra ? "Special game" : "");
    return { ...game, label, notice, retimed, moved, isDuringGame: date === today && clock >= game.start };
  }
}

export function clockLabel(time) {
  const [hour, minute] = time.split(":").map(Number);
  return `${hour % 12 || 12}${minute ? ":" + String(minute).padStart(2, "0") : ""} ${hour < 12 ? "a.m." : "p.m."}`;
}
