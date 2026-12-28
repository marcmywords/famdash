// Date helpers that work in the family's time zone (America/Los_Angeles by default).
// Dates are passed around as "YYYY-MM-DD" strings so nothing shifts across zones.

export const DOW_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

export function todayIn(tz, now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export function parseYmd(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function ymd(dt) {
  return dt.toISOString().slice(0, 10);
}

export function addDays(s, n) {
  const d = parseYmd(s);
  d.setUTCDate(d.getUTCDate() + n);
  return ymd(d);
}

export function dow(s) {
  return parseYmd(s).getUTCDay();
}

export function daysBetween(a, b) {
  return Math.round((parseYmd(b) - parseYmd(a)) / 86400000);
}

export function startOfWeek(s) {
  return addDays(s, -dow(s));
}

export function daysInMonth(s) {
  const d = parseYmd(s);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
}

export function range(start, n) {
  return Array.from({ length: n }, (_, i) => addDays(start, i));
}

// Offset in minutes of a time zone at a given instant (e.g. -480 for PST).
export function tzOffsetMinutes(tz, at) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(at);
  const v = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  const asUtc = Date.UTC(+v.year, +v.month - 1, +v.day, +v.hour, +v.minute, +v.second);
  return Math.round((asUtc - at.getTime()) / 60000);
}

// The instant that is local midnight of a YYYY-MM-DD date in tz.
export function midnightIn(tz, s) {
  const guess = parseYmd(s).getTime();
  const off = tzOffsetMinutes(tz, new Date(guess));
  let t = guess - off * 60000;
  const off2 = tzOffsetMinutes(tz, new Date(t));
  if (off2 !== off) t = guess - off2 * 60000;
  return new Date(t);
}
