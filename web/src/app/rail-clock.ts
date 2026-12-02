/** Local wall clock, 24-hour, down to the second. `Date` hours are the viewer's time zone. */
export function formatRailClock(date: Date) {
  const hour = date.getHours().toString().padStart(2, '0');
  const minute = date.getMinutes().toString().padStart(2, '0');
  const second = date.getSeconds().toString().padStart(2, '0');
  return `${hour}:${minute}:${second}`;
}
