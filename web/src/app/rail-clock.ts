function part(parts: Intl.DateTimeFormatPart[], type: Intl.DateTimeFormatPartTypes) {
  return parts.find((item) => item.type === type)?.value ?? '';
}

/** Wall clock in one zone, with the short zone name, such as `09:05:03 EST`. */
export function formatRailClock(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    timeZoneName: 'short',
  }).formatToParts(date);
  return `${part(parts, 'hour')}:${part(parts, 'minute')}:${part(parts, 'second')} ${part(parts, 'timeZoneName')}`.trim();
}

/** Accessible zone name, such as `Eastern` from `Eastern Time`. */
export function railClockName(timeZone: string, date = new Date()) {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      timeZoneName: 'longGeneric',
    }).formatToParts(date);
    const name = part(parts, 'timeZoneName');
    return name.replace(/ Time$/i, '') || timeZone;
  } catch {
    return timeZone;
  }
}
