// Chore streaks, shields and the monthly race.
//
// A day counts when a person finished every chore they had that day. Days with no chores
// for them are skipped. A missed day breaks the streak unless they hold a shield: then one
// shield is used up and the streak stays (the saved day doesn't add to it). Finishing a
// bonus job from the bucket earns one shield, up to MAX_SHIELDS, usable from the next day.
// The month is won by the longest streak built inside that month (days before the 1st
// don't count), with the most full days that month as the tiebreak.
//
// The family streak keeps going for each day that everyone who had chores finished them
// all. Shields don't apply to it: they save a person's own streak, not the family's.
// The last two weeks of results are kept per person and for the family, for the week row.
//
// A paused day (a trip, or dates set in Settings) is skipped like a day with no chores: the
// streak neither grows nor breaks, and the week row shows it as paused ('p').
//
// State is kept through yesterday and moved forward a day at a time, so history isn't
// re-read and editing chores later doesn't rewrite the past. Today is added by the
// browser the moment the last box is ticked.

import { occursOn, doneEntry } from './chores.js';
import { addDays } from './dates.js';

export const MAX_SHIELDS = 3;

export function dayStatus(chores, doneMap, pid, date) {
  const due = chores.filter((c) => c.freq !== 'bonus' && c.people.includes(pid) && occursOn(c, date));
  const done = due.filter((c) => doneEntry(doneMap, c, pid)).length;
  return { due: due.length, done };
}

export const fresh = () => ({ streak: 0, shields: 0, best: 0, month: '', run: 0, monthBest: 0, monthDays: 0, saved: 0, lastMonth: null });

export function rollMonth(ps, date) {
  const month = date.slice(0, 7);
  if (ps.month === month) return ps;
  const lastMonth = ps.month ? { month: ps.month, best: ps.monthBest, days: ps.monthDays } : ps.lastMonth;
  return { ...ps, month, run: 0, monthBest: 0, monthDays: 0, lastMonth };
}

const HIST_DAYS = 14;
export function addHist(hist, date, code) {
  const out = { ...(hist || {}), [date]: code };
  const cut = addDays(date, -(HIST_DAYS - 1));
  for (const k of Object.keys(out)) if (k < cut) delete out[k];
  return out;
}

export const freshFamily = () => ({ streak: 0, best: 0, hist: {} });

// statuses: { pid: {due, done} } for one day.
export function advanceFamily(fam, statuses, date) {
  const list = Object.values(statuses).filter((s) => s.due);
  if (!list.length) return fam;
  const full = list.every((s) => s.done === s.due);
  const streak = full ? fam.streak + 1 : 0;
  return { streak, best: Math.max(fam.best, streak), hist: addHist(fam.hist, date, full ? 'f' : 'm') };
}

export function advanceDay(ps, status, earned, date) {
  const next = { ...ps };
  if (status.due) {
    const code = status.done === status.due ? 'f' : next.shields > 0 ? 's' : 'm';
    if (date) next.hist = addHist(next.hist, date, code);
    if (status.done === status.due) {
      next.streak += 1;
      next.run += 1;
      next.monthDays += 1;
      next.best = Math.max(next.best, next.streak);
      next.monthBest = Math.max(next.monthBest, next.run);
    } else if (next.shields > 0) {
      next.shields -= 1;
      next.saved += 1;
    } else {
      next.streak = 0;
      next.run = 0;
    }
  }
  next.shields = Math.min(MAX_SHIELDS, next.shields + (earned || 0));
  return next;
}

// Move state forward to `through` (inclusive). getDone(date) gives that day's done map,
// earnedOn(date, pid) the shields earned that day.
export async function advanceTo(state, chores, people, through, getDone, earnedOn, maxDays = 400, isPaused = () => false) {
  const starts = chores.filter((c) => c.freq !== 'bonus').map((c) => c.start || c.date).filter(Boolean).sort();
  let date = state.through ? addDays(state.through, 1) : addDays(starts[0] || through, -1);
  const out = { through: state.through, people: { ...state.people }, family: state.family || freshFamily() };
  for (const p of people) out.people[p.id] ||= fresh();
  for (let i = 0; date <= through && i < maxDays; i++, date = addDays(date, 1)) {
    const statuses = {};
    if (isPaused(date)) {
      for (const p of people) {
        const s = dayStatus(chores, null, p.id, date);
        const ps = advanceDay(rollMonth(out.people[p.id], date), { due: 0, done: 0 }, earnedOn(date, p.id), date);
        if (s.due) ps.hist = addHist(ps.hist, date, 'p');
        out.people[p.id] = ps;
      }
      out.family = { ...out.family, hist: addHist(out.family.hist, date, 'p') };
      out.through = date;
      continue;
    }
    let anyDue = false;
    for (const p of people) { statuses[p.id] = dayStatus(chores, null, p.id, date); if (statuses[p.id].due) anyDue = true; }
    const doneMap = anyDue ? (await getDone(date)) || {} : {};
    for (const p of people) {
      const s = anyDue ? dayStatus(chores, doneMap, p.id, date) : statuses[p.id];
      statuses[p.id] = s;
      out.people[p.id] = advanceDay(rollMonth(out.people[p.id], date), s, earnedOn(date, p.id), date);
    }
    out.family = advanceFamily(out.family, statuses, date);
    out.through = date;
  }
  if (!out.through) out.through = through;
  return out;
}

// The days streaks are paused: date ranges from Settings, plus days a trip was on the
// calendar (recorded each day the dashboard loads, since a trip that has ended no longer shows).
export function pausedBy(ranges, logged) {
  const set = new Set(logged || []);
  return (date) => set.has(date) || (ranges || []).some((r) => r.start <= date && date <= (r.end || r.start));
}

export async function getStreaks(env, chores, people, today, isPaused = () => false) {
  const yesterday = addDays(today, -1);
  const log = (await env.FAMDASH.get('bonuslog', 'json')) || [];
  const earnedOn = (date, pid) => log.filter((e) => e.date === date && e.pid === pid).length;
  let state = (await env.FAMDASH.get('streakstate', 'json')) || { through: '', people: {} };
  const getDone = (d) => env.FAMDASH.get(`done:${d}`, 'json');
  let dirty = false;
  if (!state.family && state.through) {
    // First run with family streaks: rebuild the family streak and the week history from the start.
    // People's own streaks stay as they were.
    const re = await advanceTo({ through: '', people: {} }, chores, people, state.through || yesterday, getDone, earnedOn, 400, isPaused);
    state = { ...state, family: re.family, people: { ...state.people } };
    for (const p of people) if (state.people[p.id] && re.people[p.id]) state.people[p.id] = { ...state.people[p.id], hist: re.people[p.id].hist || {} };
    dirty = true;
  }
  if (!state.through || state.through < yesterday || people.some((p) => !state.people[p.id])) {
    state = await advanceTo(state, chores, people, yesterday, getDone, earnedOn, 400, isPaused);
    dirty = true;
  }
  if (dirty) await env.FAMDASH.put('streakstate', JSON.stringify(state));
  const out = {};
  for (const p of people) {
    const ps = rollMonth(state.people[p.id] || fresh(), today);
    out[p.id] = {
      base: ps.streak, best: ps.best, saved: ps.saved,
      shields: Math.min(MAX_SHIELDS, ps.shields + earnedOn(today, p.id)),
      month: ps.month, run: ps.run, monthBest: ps.monthBest, monthDays: ps.monthDays, lastMonth: ps.lastMonth,
      hist: ps.hist || {},
    };
  }
  const fam = state.family || freshFamily();
  out._family = { base: fam.streak, best: fam.best, hist: fam.hist || {} };
  return out;
}
