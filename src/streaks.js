// Chore streaks, shields and the monthly race.
//
// A day counts when a person finished every chore they had that day. Days with no chores
// for them are skipped. A missed day breaks the streak unless they hold a shield: then one
// shield is used up and the streak stays (the saved day doesn't add to it). Finishing a
// bonus job from the bucket earns one shield, up to MAX_SHIELDS, usable from the next day.
// The month is won by the longest streak built inside that month (days before the 1st
// don't count), with the most full days that month as the tiebreak.
//
// State is kept through yesterday and moved forward a day at a time, so history isn't
// re-read and editing chores later doesn't rewrite the past. Today is added by the
// browser the moment the last box is ticked.

import { occursOn } from './chores.js';
import { addDays } from './dates.js';

export const MAX_SHIELDS = 3;
const keyFor = (c, pid) => (c.people.length > 1 ? `${c.id}:${pid}` : c.id);

export function dayStatus(chores, doneMap, pid, date) {
  const due = chores.filter((c) => c.freq !== 'bonus' && c.people.includes(pid) && occursOn(c, date));
  const done = due.filter((c) => doneMap && doneMap[keyFor(c, pid)]).length;
  return { due: due.length, done };
}

export const fresh = () => ({ streak: 0, shields: 0, best: 0, month: '', run: 0, monthBest: 0, monthDays: 0, saved: 0, lastMonth: null });

export function rollMonth(ps, date) {
  const month = date.slice(0, 7);
  if (ps.month === month) return ps;
  const lastMonth = ps.month ? { month: ps.month, best: ps.monthBest, days: ps.monthDays } : ps.lastMonth;
  return { ...ps, month, run: 0, monthBest: 0, monthDays: 0, lastMonth };
}

export function advanceDay(ps, status, earned) {
  const next = { ...ps };
  if (status.due) {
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
export async function advanceTo(state, chores, people, through, getDone, earnedOn, maxDays = 400) {
  const starts = chores.filter((c) => c.freq !== 'bonus').map((c) => c.start || c.date).filter(Boolean).sort();
  let date = state.through ? addDays(state.through, 1) : addDays(starts[0] || through, -1);
  const out = { through: state.through, people: { ...state.people } };
  for (const p of people) out.people[p.id] ||= fresh();
  for (let i = 0; date <= through && i < maxDays; i++, date = addDays(date, 1)) {
    const statuses = {};
    let anyDue = false;
    for (const p of people) { statuses[p.id] = dayStatus(chores, null, p.id, date); if (statuses[p.id].due) anyDue = true; }
    const doneMap = anyDue ? (await getDone(date)) || {} : {};
    for (const p of people) {
      const s = anyDue ? dayStatus(chores, doneMap, p.id, date) : statuses[p.id];
      out.people[p.id] = advanceDay(rollMonth(out.people[p.id], date), s, earnedOn(date, p.id));
    }
    out.through = date;
  }
  if (!out.through) out.through = through;
  return out;
}

export async function getStreaks(env, chores, people, today) {
  const yesterday = addDays(today, -1);
  const log = (await env.FAMDASH.get('bonuslog', 'json')) || [];
  const earnedOn = (date, pid) => log.filter((e) => e.date === date && e.pid === pid).length;
  let state = (await env.FAMDASH.get('streakstate', 'json')) || { through: '', people: {} };
  if (!state.through || state.through < yesterday || people.some((p) => !state.people[p.id])) {
    state = await advanceTo(state, chores, people, yesterday, (d) => env.FAMDASH.get(`done:${d}`, 'json'), earnedOn);
    await env.FAMDASH.put('streakstate', JSON.stringify(state));
  }
  const out = {};
  for (const p of people) {
    const ps = rollMonth(state.people[p.id] || fresh(), today);
    out[p.id] = {
      base: ps.streak, best: ps.best, saved: ps.saved,
      shields: Math.min(MAX_SHIELDS, ps.shields + earnedOn(today, p.id)),
      month: ps.month, run: ps.run, monthBest: ps.monthBest, monthDays: ps.monthDays, lastMonth: ps.lastMonth,
    };
  }
  return out;
}
