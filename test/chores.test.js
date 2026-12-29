import test from 'node:test';
import assert from 'node:assert/strict';
import { occursOn, describe } from '../src/chores.js';
import { midnightIn, todayIn, startOfWeek } from '../src/dates.js';

test('weekly on chosen days', () => {
  const c = { freq: 'weekly', days: [1, 4] };
  assert.equal(occursOn(c, '2026-12-28'), true); // Monday
  assert.equal(occursOn(c, '2026-12-29'), false);
  assert.equal(occursOn(c, '2026-12-31'), true); // Thursday
});

test('every other week counts from the start week', () => {
  const c = { freq: 'biweekly', days: [6], start: '2026-12-27' };
  assert.equal(occursOn(c, '2027-01-02'), true);
  assert.equal(occursOn(c, '2027-01-09'), false);
  assert.equal(occursOn(c, '2027-01-16'), true);
  assert.equal(occursOn(c, '2026-12-26'), false); // before start
});

test('monthly by date clamps to month end', () => {
  const c = { freq: 'monthly', monthMode: 'date', monthDay: 31 };
  assert.equal(occursOn(c, '2027-02-28'), true);
  assert.equal(occursOn(c, '2027-01-31'), true);
  assert.equal(occursOn(c, '2027-01-30'), false);
});

test('monthly nth and last weekday', () => {
  const second = { freq: 'monthly', monthMode: 'nth', nth: 2, nthWeekday: 6 };
  assert.equal(occursOn(second, '2027-01-09'), true);
  assert.equal(occursOn(second, '2027-01-02'), false);
  const last = { freq: 'monthly', monthMode: 'nth', nth: -1, nthWeekday: 0 };
  assert.equal(occursOn(last, '2027-01-31'), true);
  assert.equal(occursOn(last, '2027-01-24'), false);
});

test('describe', () => {
  assert.equal(describe({ freq: 'monthly', monthMode: 'date', monthDay: 2 }), 'Monthly on the 2nd');
  assert.equal(describe({ freq: 'biweekly', days: [6] }), 'Every other Sat');
});

test('dates in Pacific time', () => {
  assert.equal(midnightIn('America/Los_Angeles', '2026-12-28').toISOString(), '2026-12-28T08:00:00.000Z');
  assert.equal(midnightIn('America/Los_Angeles', '2027-07-04').toISOString(), '2027-07-04T07:00:00.000Z');
  assert.equal(todayIn('America/Los_Angeles', new Date('2026-12-29T05:00:00Z')), '2026-12-28');
  assert.equal(startOfWeek('2026-12-31'), '2026-12-27');
});

import { planWeekStart, mealsByWeekday, mealsForDates } from '../src/meals.js';
test('meal plan week', () => {
  assert.equal(planWeekStart('2026-12-27'), '2026-12-27'); // Sunday
  assert.equal(planWeekStart('2026-12-26'), '2026-12-27'); // Saturday -> next week
  assert.equal(planWeekStart('2026-12-29'), '2026-12-27'); // Tuesday -> this week
});

test('dinners land on matching weekdays', () => {
  const m = mealsByWeekday({ data: { plan: [{ key: 'sun', title: 'Kofta' }, { key: 'thu', title: 'Huli Huli' }], recipes: [] } }, 'America/Los_Angeles');
  const out = mealsForDates(m, ['2026-12-31', '2027-01-01', '2027-01-03']);
  assert.equal(out.byDate['2026-12-31'].title, 'Huli Huli');
  assert.equal(out.byDate['2027-01-01'], undefined);
  assert.equal(out.byDate['2027-01-03'].title, 'Kofta');
});

test('dinners show only for the planned week, not again the week after', () => {
  const byDow = { 0: { title: 'Chili' }, 2: { title: 'Pitas' } };
  const dates = ['2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04', '2027-01-05'];
  const m = mealsForDates({ byDow, planWeek: '2026-12-27' }, dates);
  assert.equal(m.byDate['2026-12-29'].title, 'Pitas');
  assert.equal(m.byDate['2027-01-03'], undefined);
  assert.equal(m.byDate['2027-01-05'], undefined);
});
