const calendarUrl = document.getElementById("calendarUrl");
const copyButton = document.getElementById("copyCalendarUrl");
const copyStatus = document.querySelector(".calendar-status");

copyButton.hidden = false;
copyButton.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(calendarUrl.value);
    copyStatus.textContent = "Calendar URL copied.";
  } catch {
    calendarUrl.focus();
    calendarUrl.select();
    copyStatus.textContent = "URL selected. Use your device’s Copy command.";
  }
});

copyButton.closest("details").addEventListener("toggle", event => {
  if (!event.currentTarget.open) copyStatus.textContent = "";
});
