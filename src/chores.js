// Chores: repeating tasks for each person, stored in KV.
//
// A chore looks like:
// {
//   id, title, people: ['p3'],
//   freq: 'weekly' | 'biweekly' | 'monthly',
//   days: [1, 3, 5],            // weekdays for weekly / biweekly (0 = Sunday)
//   start: '2026-12-28',        // first date it can appear; biweekly counts weeks from here
//   monthMode: 'date' | 'nth',  // monthly: a day of the month, or "the 2nd Saturday"
//   monthDay: 15, nth: 2, nthWeekday: 6   // nth = 1..4, or -1 for "last"
//   each: false                 // several people: true = each does their own, false = one shared job
// }
import { dow, daysBetween, startOfWeek, daysInMonth, parseYmd } from './dates.js';

export function occursOn(chore, date) {
  if (chore.start && date < chore.start) return false;
  if (chore.end && date > chore.end) return false;
  const d = dow(date);
  switch (chore.freq) {
    case 'daily':
      return true;
    case 'once':
      return date === chore.date;
    case 'biweekly': {
      if (!(chore.days || []).includes(d)) return false;
      const weeks = Math.floor(daysBetween(startOfWeek(chore.start || date), startOfWeek(date)) / 7);
      return ((weeks % 2) + 2) % 2 === 0;
    }
    case 'monthly': {
      const day = parseYmd(date).getUTCDate();
      const dim = daysInMonth(date);
      if (chore.monthMode === 'nth') {
        if (d !== Number(chore.nthWeekday)) return false;
        const nth = Number(chore.nth);
        if (nth === -1) return day + 7 > dim;
        return Math.ceil(day / 7) === nth;
      }
      return day === Math.min(Number(chore.monthDay) || 1, dim);
    }
    case 'weekly':
    default:
      return (chore.days || []).includes(d);
  }
}

export function choresFor(chores, dates) {
  const out = {};
  for (const date of dates) {
    out[date] = chores.filter((c) => occursOn(c, date)).map((c) => c.id);
  }
  return out;
}

const FREQS = new Set(['once', 'daily', 'weekly', 'biweekly', 'monthly', 'bonus']);

export function cleanChore(input, existingId) {
  const c = {
    id: existingId || input.id || 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    title: String(input.title || '').trim().slice(0, 80),
    people: Array.isArray(input.people) ? input.people.map(String).slice(0, 8) : [],
    freq: FREQS.has(input.freq) ? input.freq : 'weekly',
    days: Array.isArray(input.days) ? [...new Set(input.days.map(Number).filter((n) => n >= 0 && n <= 6))].sort() : [],
    start: /^\d{4}-\d{2}-\d{2}$/.test(input.start || '') ? input.start : undefined,
    date: /^\d{4}-\d{2}-\d{2}$/.test(input.date || '') ? input.date : undefined,
    monthMode: input.monthMode === 'nth' ? 'nth' : 'date',
    monthDay: Math.min(31, Math.max(1, Number(input.monthDay) || 1)),
    nth: [1, 2, 3, 4, -1].includes(Number(input.nth)) ? Number(input.nth) : 1,
    nthWeekday: Math.min(6, Math.max(0, Number(input.nthWeekday) || 0)),
    icon: String(input.icon || '').replace(/[^a-z-]/g, '').slice(0, 24),
    again: Boolean(input.again),
    each: Boolean(input.each),
  };
  if (!c.title) throw new Error('A chore needs a name.');
  if (!c.people.length && c.freq !== 'bonus') throw new Error('Pick who the chore is for.');
  if ((c.freq === 'weekly' || c.freq === 'biweekly') && !c.days.length) throw new Error('Pick at least one day.');
  if (c.freq === 'once' && !c.date) throw new Error('Pick the day.');
  return c;
}

export function describe(c) {
  const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const days = (c.days || []).map((d) => names[d]).join(', ');
  if (c.freq === 'bonus') return c.again ? 'Bonus job, can be done again' : 'Bonus job, once';
  if (c.freq === 'daily') return 'Every day';
  if (c.freq === 'once') return `Just on ${new Date(`${c.date}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' })}`;
  if (c.freq === 'weekly') return (c.days || []).length === 7 ? 'Every day' : `Every ${days}`;
  if (c.freq === 'biweekly') return `Every other ${days}`;
  if (c.monthMode === 'nth') {
    const ord = { 1: '1st', 2: '2nd', 3: '3rd', 4: '4th', '-1': 'Last' }[c.nth];
    return `${ord} ${['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][c.nthWeekday]} monthly`;
  }
  return `Monthly on the ${c.monthDay}${['th', 'st', 'nd', 'rd'][(c.monthDay % 100 > 10 && c.monthDay % 100 < 14) || c.monthDay % 10 > 3 ? 0 : c.monthDay % 10]}`;
}

// A chore for several people is one shared job unless it's marked "each does their own".
// A shared job has one check (key = chore id) that counts for everyone on it; an
// each-their-own chore has one check per person (key = "id:pid").
export function isShared(c) {
  return (c.people || []).length > 1 && !c.each;
}
export function doneKey(c, pid) {
  return (c.people || []).length > 1 && c.each ? `${c.id}:${pid}` : c.id;
}
// The check that marks this chore done for this person, or null. Shared jobs checked
// before they were shared were saved per person, so any of those counts too.
export function doneEntry(doneMap, c, pid) {
  if (!doneMap) return null;
  if (doneMap[doneKey(c, pid)]) return doneMap[doneKey(c, pid)];
  if (isShared(c)) {
    for (const k of Object.keys(doneMap)) if (k.startsWith(c.id + ':')) return doneMap[k];
  }
  return null;
}
