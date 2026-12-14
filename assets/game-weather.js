const maxForecastAge = 30 * 60 * 60 * 1000;

export function freshForecast(issuedAt, now) {
  const age = now - Date.parse(issuedAt);
  return age >= 0 && age < maxForecastAge;
}

export function weatherLine(game, message, forecast, now = Date.now()) {
  if (game.notice) return { text: game.notice };
  const text = typeof message?.text === "string" ? message.text.trim() : "";
  if (text && now < Date.parse(message.expiresAt)) return { text };
  if (game.isDuringGame) return { text: "AND IT'S GREAT" };

  const day = forecast?.games?.[game.date];
  if (!day || !freshForecast(forecast.issuedAt, now) || game.start !== "07:00" ||
      game.end !== "08:00" || game.moved || game.canceled) {
    return { text: "rain or shine" };
  }
  if (!day.fact) return { text: day.aside };
  const { date, before, link, after } = day.fact;
  return {
    before, link, after,
    href: date && `/almanac/?metric=firstPull&year=${date.slice(0, 4)}&date=${date}#explore`,
  };
}
