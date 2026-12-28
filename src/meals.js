// Dinners from the meal planner (its Google Apps Script backend, read-only call).
import { DOW_KEYS, todayIn, addDays, dow } from './dates.js';

// The planner keeps one week at a time and only records when it was loaded (wrev).
// The week is taken to start on the Sunday nearest the load day: loaded Thu-Sat counts as
// next week, loaded Sun-Wed counts as that week.
export function planWeekStart(loadedDate) {
  const d = dow(loadedDate);
  return d >= 4 ? addDays(loadedDate, 7 - d) : addDays(loadedDate, -d);
}

export function mealsByDate(result, tz) {
  const data = result.data || {};
  const plan = Array.isArray(data.plan) ? data.plan : [];
  const recipes = Array.isArray(data.recipes) ? data.recipes : [];
  const loaded = result.wrev ? todayIn(tz, new Date(Number(result.wrev))) : todayIn(tz);
  const weekStart = planWeekStart(loaded);
  const out = {};
  for (const p of plan) {
    const i = DOW_KEYS.indexOf(String(p.key || '').slice(0, 3).toLowerCase());
    if (i < 0) continue;
    const r = recipes.find((x) => x.key === p.key) || {};
    out[addDays(weekStart, i)] = {
      title: p.title || r.title || 'Dinner',
      desc: p.desc || '',
      meta: r.meta || '',
      prep: (p.tasks || []).map((t) => t.text).slice(0, 6),
    };
  }
  return { title: data.title || '', weekStart, byDate: out };
}

export async function getMeals(env) {
  if (!env.MEAL_API_URL) return { title: '', byDate: {}, missing: true };
  const url = `${env.MEAL_API_URL}?action=getBootstrap`;
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`Meal planner answered ${res.status}`);
  const body = await res.json();
  if (!body.ok) throw new Error(body.error || 'Meal planner error');
  return mealsByDate(body.result, env.TZ || 'America/Los_Angeles');
}
