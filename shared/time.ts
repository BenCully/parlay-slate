/** America/New_York calendar day for a timestamp, as YYYY-MM-DD. */
export function easternDay(when: Date | string | number = new Date()) {
  const date = when instanceof Date ? when : new Date(when);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
}

/** Eastern kickoff, such as `Sat Nov 21, 6:00 PM`. */
export function kickoffLabel(iso: string, timeZone = 'America/New_York') {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hourCycle: 'h12',
  }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? '';
  return `${part('weekday')} ${part('month')} ${part('day')}, ${part('hour')}:${part('minute')} ${part('dayPeriod')}`;
}

export function isCalendarDay(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  if (year == null || month == null || day == null) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/** Age of a quote. Null when the save did not record a time. */
export function quoteAge(iso: string | null | undefined, now = Date.now()) {
  if (!iso) return null;
  const then = Date.parse(iso);
  if (!Number.isFinite(then)) return null;
  const minutes = Math.round((now - then) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min old`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} hr old`;
  return `${Math.round(hours / 24)} days old`;
}

/** "Prices 6h old" once a quote is older than `staleAfterHours`. Null when it is not, or the time is missing. */
export function stalePriceLabel(iso: string | null | undefined, now = Date.now(), staleAfterHours = 3) {
  if (!iso) return null;
  const then = Date.parse(iso);
  if (!Number.isFinite(then)) return null;
  const age = (now - then) / 3_600_000;
  if (!(age > staleAfterHours)) return null;
  return `Prices ${Math.max(1, Math.round(age))}h old`;
}

/** The quote-age line, with the stale warning appended when the quote is past the threshold. */
export function quoteAgeLabel(iso: string | null | undefined, now = Date.now(), staleAfterHours = 3) {
  const age = quoteAge(iso, now);
  if (!age) return null;
  const stale = stalePriceLabel(iso, now, staleAfterHours);
  if (!stale) return age;
  const text = `${age} · ${stale}`;
  return text.length <= 40 ? text : age;
}
