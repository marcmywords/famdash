// A small, fast iCalendar (.ics) reader for Google Calendar's "secret address in iCal format".
// It only keeps events that touch the requested window and expands common repeat rules
// (daily, weekly, monthly, yearly with INTERVAL, COUNT, UNTIL, BYDAY, BYMONTHDAY, BYMONTH,
// EXDATE and edited single occurrences). Workers on the free plan get little CPU time,
// so this avoids building a full object tree for the whole calendar.
import { addDays, daysBetween, dow, parseYmd, daysInMonth, midnightIn, tzOffsetMinutes, todayIn } from './dates.js';

const DAY_CODES = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };
const MAX_STEPS = 60000;

function unfold(text) {
  return text.replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '').split(/\r?\n/);
}

function splitProp(line) {
  // NAME;PARAM=x;PARAM2="y:z":VALUE  -> find first ':' not inside quotes
  let inQ = false, i = 0;
  for (; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') inQ = !inQ;
    else if (ch === ':' && !inQ) break;
  }
  const head = line.slice(0, i), value = line.slice(i + 1);
  const parts = head.split(';');
  const params = {};
  for (const p of parts.slice(1)) {
    const eq = p.indexOf('=');
    if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, '');
  }
  return { name: parts[0].toUpperCase(), params, value };
}

function unescapeText(s) {
  return s.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1');
}

// Returns { date: 'YYYY-MM-DD', time: 'HH:MM:SS' | null, tz: 'UTC' | tzid | null }
function parseTime(value, params) {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(value.trim());
  if (!m) return null;
  const date = `${m[1]}-${m[2]}-${m[3]}`;
  if (!m[4] || params.VALUE === 'DATE') return { date, time: null, tz: null };
  return { date, time: `${m[4]}:${m[5]}:${m[6]}`, tz: m[7] ? 'UTC' : (params.TZID || null) };
}

const tzOk = new Map();
function validTz(tz) {
  if (!tzOk.has(tz)) {
    let ok = true;
    try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); } catch { ok = false; }
    tzOk.set(tz, ok);
  }
  return tzOk.get(tz);
}

// Wall-clock date+time in a zone -> epoch ms.
function toInstant(t, fallbackTz) {
  if (!t.time) return midnightIn(fallbackTz, t.date).getTime();
  const [h, mi, s] = t.time.split(':').map(Number);
  const wall = parseYmd(t.date).getTime() + ((h * 60 + mi) * 60 + s) * 1000;
  if (t.tz === 'UTC') return wall;
  const tz = t.tz && validTz(t.tz) ? t.tz : fallbackTz;
  const off = tzOffsetMinutes(tz, new Date(wall));
  let inst = wall - off * 60000;
  const off2 = tzOffsetMinutes(tz, new Date(inst));
  if (off2 !== off) inst = wall - off2 * 60000;
  return inst;
}

function parseDuration(v) {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(v || '');
  if (!m) return null;
  const ms = ((((+m[2] || 0) * 7 + (+m[3] || 0)) * 24 + (+m[4] || 0)) * 60 + (+m[5] || 0)) * 60000 + (+m[6] || 0) * 1000;
  return m[1] === '-' ? -ms : ms;
}

function parseRule(v) {
  const r = {};
  for (const part of v.split(';')) {
    const [k, val] = part.split('=');
    if (k) r[k.toUpperCase()] = val;
  }
  return {
    freq: r.FREQ,
    interval: Math.max(1, parseInt(r.INTERVAL || '1', 10)),
    count: r.COUNT ? parseInt(r.COUNT, 10) : null,
    until: r.UNTIL ? parseTime(r.UNTIL, {}) : null,
    byday: r.BYDAY ? r.BYDAY.split(',').map((x) => {
      const mm = /^([+-]?\d+)?([A-Z]{2})$/.exec(x.trim());
      return mm ? { n: mm[1] ? parseInt(mm[1], 10) : 0, d: DAY_CODES[mm[2]] } : null;
    }).filter(Boolean) : null,
    bymonthday: r.BYMONTHDAY ? r.BYMONTHDAY.split(',').map(Number) : null,
    bymonth: r.BYMONTH ? r.BYMONTH.split(',').map(Number) : null,
    wkst: DAY_CODES[r.WKST] ?? 1,
  };
}

function nthWeekdaysOfMonth(year, month, n, d) {
  // month is 1-12; returns YYYY-MM-DD dates matching "nth weekday d" (n=0: every one)
  const first = `${year}-${String(month).padStart(2, '0')}-01`;
  const dim = daysInMonth(first);
  const all = [];
  for (let day = 1; day <= dim; day++) {
    const s = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    if (dow(s) === d) all.push(s);
  }
  if (n === 0) return all;
  const pick = n > 0 ? all[n - 1] : all[all.length + n];
  return pick ? [pick] : [];
}

function monthDates(year, month, rule, startDate) {
  const first = `${year}-${String(month).padStart(2, '0')}-01`;
  const dim = daysInMonth(first);
  let dates = [];
  if (rule.byday) {
    for (const b of rule.byday) dates.push(...nthWeekdaysOfMonth(year, month, b.n, b.d));
  }
  if (rule.bymonthday) {
    const md = rule.bymonthday.map((n) => (n < 0 ? dim + n + 1 : n)).filter((n) => n >= 1 && n <= dim)
      .map((n) => `${first.slice(0, 8)}${String(n).padStart(2, '0')}`);
    dates = rule.byday ? dates.filter((d) => md.includes(d)) : md;
  }
  if (!rule.byday && !rule.bymonthday) {
    const want = parseYmd(startDate).getUTCDate();
    if (want <= dim) dates.push(`${first.slice(0, 8)}${String(want).padStart(2, '0')}`);
  }
  return [...new Set(dates)].sort();
}

// Yields candidate local dates for the rule, in order, starting at dtstart's date.
// With skipTo (only when there's no COUNT to keep), jump whole intervals ahead to near that date.
function* ruleDates(rule, startDate, skipTo) {
  const start = parseYmd(startDate);
  const gap = skipTo && skipTo > startDate ? daysBetween(startDate, skipTo) : 0;
  if (rule.freq === 'DAILY') {
    const from = gap > 0 ? addDays(startDate, Math.floor(gap / rule.interval) * rule.interval) : startDate;
    for (let d = from; ; d = addDays(d, rule.interval)) {
      if (!rule.byday || rule.byday.some((b) => b.d === dow(d))) yield d;
    }
  } else if (rule.freq === 'WEEKLY') {
    const days = rule.byday ? rule.byday.map((b) => b.d) : [dow(startDate)];
    const offsetFromWkst = (dow(startDate) - rule.wkst + 7) % 7;
    let weekStart = addDays(startDate, -offsetFromWkst);
    if (gap > 14) weekStart = addDays(weekStart, Math.floor((gap - 7) / (7 * rule.interval)) * 7 * rule.interval);
    const order = days.map((d) => (d - rule.wkst + 7) % 7).sort((a, b) => a - b);
    for (;;) {
      for (const o of order) yield addDays(weekStart, o);
      weekStart = addDays(weekStart, 7 * rule.interval);
    }
  } else if (rule.freq === 'MONTHLY') {
    let y = start.getUTCFullYear(), m = start.getUTCMonth() + 1;
    if (gap > 62) {
      const to = parseYmd(skipTo), months = (to.getUTCFullYear() - y) * 12 + (to.getUTCMonth() + 1 - m) - 1;
      const jump = Math.max(0, Math.floor(months / rule.interval) * rule.interval);
      m += jump; while (m > 12) { m -= 12; y += 1; }
    }
    for (;;) {
      if (!rule.bymonth || rule.bymonth.includes(m)) yield* monthDates(y, m, rule, startDate);
      m += rule.interval;
      while (m > 12) { m -= 12; y += 1; }
    }
  } else if (rule.freq === 'YEARLY') {
    let y = start.getUTCFullYear();
    for (;;) {
      const months = rule.bymonth || [start.getUTCMonth() + 1];
      for (const m of months) {
        if (rule.byday || rule.bymonthday) yield* monthDates(y, m, rule, startDate);
        else {
          const s = `${y}-${String(m).padStart(2, '0')}-${startDate.slice(8)}`;
          if (parseYmd(s).getUTCMonth() + 1 === m) yield s; // skips Feb 29 in other years
        }
      }
      y += rule.interval;
    }
  }
}

function occurrenceKey(t, fallbackTz) {
  return t.time ? String(toInstant(t, fallbackTz)) : t.date;
}

/**
 * Parse ICS text and return events overlapping [fromDate, toDate) (local dates in tz).
 */
export function eventsInWindow(text, { tz, fromDate, toDate, calendarId = '' }) {
  const winStart = midnightIn(tz, fromDate).getTime();
  const winEnd = midnightIn(tz, toDate).getTime();
  const lines = unfold(text);
  const masters = [];
  const overrides = new Map(); // uid -> Map(key -> event)
  let cur = null;
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') { cur = { exdates: new Set() }; continue; }
    if (line === 'END:VEVENT') {
      if (cur && cur.start) {
        if (cur.recurrenceId) {
          if (!overrides.has(cur.uid)) overrides.set(cur.uid, new Map());
          overrides.get(cur.uid).set(occurrenceKey(cur.recurrenceId, tz), cur);
        } else masters.push(cur);
      }
      cur = null; continue;
    }
    if (!cur) continue;
    const { name, params, value } = splitProp(line);
    switch (name) {
      case 'UID': cur.uid = value; break;
      case 'SUMMARY': cur.title = unescapeText(value); break;
      case 'LOCATION': cur.location = unescapeText(value); break;
      case 'DESCRIPTION': cur.description = unescapeText(value); break;
      case 'STATUS': cur.status = value.toUpperCase(); break;
      case 'DTSTART': cur.start = parseTime(value, params); break;
      case 'DTEND': cur.end = parseTime(value, params); break;
      case 'DURATION': cur.duration = parseDuration(value); break;
      case 'RRULE': cur.rrule = parseRule(value); break;
      case 'RECURRENCE-ID': cur.recurrenceId = parseTime(value, params); break;
      case 'EXDATE':
        for (const v of value.split(',')) {
          const t = parseTime(v, params);
          if (t) cur.exdates.add(occurrenceKey(t, tz));
        }
        break;
      default: break;
    }
  }

  const out = [];
  const emit = (ev, startT, uidKey) => {
    if (ev.status === 'CANCELLED') return;
    const allDay = !startT.time;
    let s, e;
    if (allDay) {
      s = midnightIn(tz, startT.date).getTime();
      const lenDays = ev.end && !ev.end.time
        ? Math.max(1, Math.round((parseYmd(ev.end.date) - parseYmd(ev.start.date)) / 86400000)) : 1;
      e = midnightIn(tz, addDays(startT.date, lenDays)).getTime();
    } else {
      s = toInstant(startT, tz);
      const len = ev.end ? toInstant(ev.end, tz) - toInstant(ev.start, tz) : (ev.duration ?? 0);
      e = s + Math.max(0, len);
    }
    const overlaps = s < winEnd && (e > winStart || (e === s && s >= winStart));
    if (!overlaps) return;
    out.push({
      id: `${calendarId}:${uidKey}`,
      calendarId,
      title: ev.title || '(No title)',
      location: ev.location || '',
      description: (ev.description || '').slice(0, 2000),
      allDay,
      start: new Date(s).toISOString(),
      end: new Date(e).toISOString(),
      startDate: allDay ? startT.date : todayIn(tz, new Date(s)),
      endDate: allDay ? todayIn(tz, new Date(e - 1)) : todayIn(tz, new Date(Math.max(s, e - 1))),
    });
  };

  // Cheap date-string checks first, so years of old events cost almost nothing.
  const earlyCut = addDays(fromDate, -41), lateCut = addDays(toDate, 2);
  for (const ev of masters) {
    const ov = overrides.get(ev.uid);
    if (!ev.rrule) {
      if (ev.start.date > lateCut) continue;
      if (ev.start.date < earlyCut && (!ev.end || ev.end.date < earlyCut)) continue;
      emit(ev, ev.start, ev.uid);
      continue;
    }
    const rule = ev.rrule;
    if (!['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(rule.freq)) continue;
    const untilMs = rule.until ? (rule.until.time ? toInstant(rule.until, tz) : midnightIn(tz, addDays(rule.until.date, 1)).getTime() - 1) : Infinity;
    const startMs = toInstant(ev.start, tz);
    let n = 0, steps = 0;
    if (rule.until && rule.until.date < earlyCut) continue;
    for (const date of ruleDates(rule, ev.start.date, rule.count ? null : earlyCut)) {
      if (++steps > MAX_STEPS) break;
      if (date > lateCut) break;
      if (!rule.count && date < earlyCut) continue;
      const t = { date, time: ev.start.time, tz: ev.start.tz };
      const inst = toInstant(t, tz);
      if (inst < startMs) continue;
      if (inst > untilMs) break;
      if (inst >= winEnd) break;
      n += 1;
      if (rule.count && n > rule.count) break;
      const key = occurrenceKey(t, tz);
      if (ev.exdates.has(key)) continue;
      if (ov && ov.has(key)) continue; // edited occurrence is emitted below
      if (inst < winStart - 40 * 86400000) continue; // far in the past (keeps multi-day events)
      emit(ev, t, `${ev.uid}:${key}`);
    }
  }
  for (const [uid, map] of overrides) {
    for (const [key, ev] of map) {
      emit(ev, ev.start, `${uid}:${key}`);
    }
  }
  out.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
  return out;
}
