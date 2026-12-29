// Dinners from the meal planner (its Google Apps Script backend, read-only call).
import { DOW_KEYS, todayIn, addDays, dow } from './dates.js';

// The planner holds one plan at a time, keyed by weekday (sun..sat), and its own app shows
// that plan as "this week" until a new week is loaded. famdash does the same: each day on
// the dashboard shows the planned dinner for that weekday.
export function planWeekStart(loadedDate) {
  const d = dow(loadedDate);
  return d >= 4 ? addDays(loadedDate, 7 - d) : addDays(loadedDate, -d);
}

export function mealsByWeekday(result, tz) {
  const data = result.data || {};
  const plan = Array.isArray(data.plan) ? data.plan : [];
  const recipes = Array.isArray(data.recipes) ? data.recipes : [];
  const loaded = result.wrev ? todayIn(tz, new Date(Number(result.wrev))) : '';
  const byDow = {};
  for (const p of plan) {
    const i = DOW_KEYS.indexOf(String(p.key || '').slice(0, 3).toLowerCase());
    if (i < 0) continue;
    const r = recipes.find((x) => x.key === p.key) || {};
    byDow[i] = {
      title: p.title || r.title || 'Dinner',
      desc: p.desc || '',
      meta: r.meta || '',
      prep: (p.tasks || []).map((t) => t.text).slice(0, 6),
    };
  }
  return { title: data.title || '', loaded, planWeek: loaded ? planWeekStart(loaded) : '', byDow };
}

// Only the week the plan is for gets dinners: the plan doesn't repeat into the next week.
// Without a load date, only the first seven days shown get them.
export function mealsForDates(meals, dates) {
  const byDate = {};
  const from = meals.planWeek || dates[0], to = addDays(from, 6);
  for (const date of dates) {
    if (date < from || date > to) continue;
    const m = meals.byDow ? meals.byDow[dow(date)] : null;
    if (m) byDate[date] = m;
  }
  return { ...meals, byDate };
}

export async function getMeals(env) {
  if (!env.MEAL_API_URL) return { title: '', byDow: {}, missing: true };
  const url = `${env.MEAL_API_URL}?action=getBootstrap`;
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`Meal planner answered ${res.status}`);
  const body = await res.json();
  if (!body.ok) throw new Error(body.error || 'Meal planner error');
  return mealsByWeekday(body.result, env.TZ || 'America/Los_Angeles');
}
