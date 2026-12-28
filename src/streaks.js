// Chore streaks. A day counts when a person finished every chore they had that day.
// Days with no chores for them are skipped, so they neither add to nor break a streak.
// Today never breaks a streak: it only adds one once today's chores are all done
// (the browser adds that part, so the flame lights up the moment the last box is ticked).

import { occursOn } from './chores.js';
import { addDays } from './dates.js';

const keyFor = (c, pid) => (c.people.length > 1 ? `${c.id}:${pid}` : c.id);

export function dayStatus(chores, doneMap, pid, date) {
  const due = chores.filter((c) => c.people.includes(pid) && occursOn(c, date));
  const done = due.filter((c) => doneMap && doneMap[keyFor(c, pid)]).length;
  return { due: due.length, done };
}

// Streak through yesterday for each person. getDone(date) returns that day's done map.
export async function streaksThrough(chores, people, yesterday, getDone, maxDays = 400) {
  const out = Object.fromEntries(people.map((p) => [p.id, 0]));
  const starts = chores.map((c) => c.start || c.date).filter(Boolean).sort();
  const earliest = starts[0];
  if (!earliest) return out;
  const alive = new Set(people.map((p) => p.id));
  let date = yesterday;
  for (let i = 0; i < maxDays && alive.size && date >= earliest; i++, date = addDays(date, -1)) {
    const dueAny = [...alive].some((pid) => dayStatus(chores, null, pid, date).due > 0);
    if (!dueAny) continue;
    const doneMap = (await getDone(date)) || {};
    for (const pid of [...alive]) {
      const s = dayStatus(chores, doneMap, pid, date);
      if (!s.due) continue;
      if (s.done === s.due) out[pid] += 1;
      else alive.delete(pid);
    }
  }
  return out;
}

function hash(s) {
  let h = 0;
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return (h >>> 0).toString(36);
}

export async function getStreaks(env, chores, people, today) {
  const yesterday = addDays(today, -1);
  const cacheKey = `streakbase:${yesterday}:${hash(JSON.stringify(chores) + people.map((p) => p.id).join())}`;
  let base = await env.FAMDASH.get(cacheKey, 'json');
  if (!base) {
    base = await streaksThrough(chores, people, yesterday, (d) => env.FAMDASH.get(`done:${d}`, 'json'));
    await env.FAMDASH.put(cacheKey, JSON.stringify(base), { expirationTtl: 2 * 86400 });
  }
  // Best streak ever, kept as people reach it.
  const best = (await env.FAMDASH.get('streakbest', 'json')) || {};
  const todayDone = (await env.FAMDASH.get(`done:${today}`, 'json')) || {};
  let changed = false;
  const out = {};
  for (const p of people) {
    const t = dayStatus(chores, todayDone, p.id, today);
    const current = (base[p.id] || 0) + (t.due && t.done === t.due ? 1 : 0);
    if (current > (best[p.id] || 0)) { best[p.id] = current; changed = true; }
    out[p.id] = { base: base[p.id] || 0, best: best[p.id] || 0 };
  }
  if (changed) await env.FAMDASH.put('streakbest', JSON.stringify(best));
  return out;
}
