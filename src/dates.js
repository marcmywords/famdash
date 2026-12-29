// Date helpers that work in the family's time zone (America/Los_Angeles by default).
// Dates are passed around as "YYYY-MM-DD" strings so nothing shifts across zones.

export const DOW_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

// Building an Intl formatter is slow, and Workers get little CPU, so keep one per zone.
const dayFmts = new Map();
export function todayIn(tz, now = new Date()) {
  let f = dayFmts.get(tz);
  if (!f) { f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }); dayFmts.set(tz, f); }
  return f.format(now);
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
// Offsets only change on the hour (or half hour) at most, so remember them per zone and
// quarter hour.
const offFmts = new Map();
const offMemo = new Map();
export function tzOffsetMinutes(tz, at) {
  const ms = at.getTime();
  const key = tz + '|' + Math.floor(ms / 900000);
  const known = offMemo.get(key);
  if (known !== undefined) return known;
  let f = offFmts.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    offFmts.set(tz, f);
  }
  const v = {};
  for (const p of f.formatToParts(at)) v[p.type] = p.value;
  const asUtc = Date.UTC(+v.year, +v.month - 1, +v.day, +v.hour, +v.minute, +v.second);
  const off = Math.round((asUtc - ms) / 60000);
  if (offMemo.size > 50000) offMemo.clear();
  offMemo.set(key, off);
  return off;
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
