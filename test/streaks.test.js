import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceTo, fresh, pausedBy } from '../src/streaks.js';

const people = [{ id: 'a' }, { id: 'b' }];
// a: every day. b: Mondays and Wednesdays (2026-12-21 is a Monday).
const chores = [
  { id: 'c1', title: 'Dishes', people: ['a'], freq: 'daily', start: '2026-12-20' },
  { id: 'c2', title: 'Trash', people: ['b'], freq: 'weekly', days: [1, 3], start: '2026-12-20' },
  { id: 'c3', title: 'Feed dog', people: ['a', 'b'], freq: 'weekly', days: [3], start: '2026-12-20' },
  { id: 'x', title: 'Wash the car', people: [], freq: 'bonus' },
];
const run = (done, earned = {}, through = '2026-12-27') =>
  advanceTo({ through: '', people: {} }, chores, people, through, async (d) => done[d], (d, p) => earned[`${d}:${p}`] || 0);

test('full days count, empty days skip, a miss breaks it', async () => {
  const done = {
    '2026-12-20': { c1: {} }, '2026-12-21': { c1: {}, c2: {} }, '2026-12-22': { c1: {} },
    '2026-12-23': { c1: {}, c2: {}, 'c3:a': {}, 'c3:b': {} }, '2026-12-24': { c1: {} },
    '2026-12-25': {}, '2026-12-26': { c1: {} }, '2026-12-27': { c1: {} },
  };
  const s = await run(done);
  assert.equal(s.through, '2026-12-27');
  assert.equal(s.people.a.streak, 2);
  assert.equal(s.people.a.best, 5);
  assert.equal(s.people.b.streak, 2);
});

test('a shield saves a missed day and is used up', async () => {
  const done = { '2026-12-20': { c1: {} }, '2026-12-21': { c1: {} }, '2026-12-22': {}, '2026-12-23': {} };
  const s = await run(done, { '2026-12-20:a': 1 }, '2026-12-22');
  assert.equal(s.people.a.streak, 2);   // 20, 21, 22 saved
  assert.equal(s.people.a.shields, 0);
  assert.equal(s.people.a.saved, 1);
  const s2 = await advanceTo(s, chores, people, '2026-12-23', async (d) => done[d], () => 0);
  assert.equal(s2.people.a.streak, 0);  // no shield left
});

test('the month race only counts days inside the month', async () => {
  const done = {};
  for (let d = 28; d <= 31; d++) done[`2026-12-${d}`] = { c1: {} };
  done['2026-12-30']['c3:a'] = {};
  done['2027-01-01'] = { c1: {} };
  const s = await advanceTo({ through: '2026-12-27', people: { a: { ...fresh(), month: '2026-12', streak: 8, run: 8, monthBest: 8, monthDays: 8 }, b: fresh() } },
    chores, people, '2027-01-01', async (d) => done[d], () => 0);
  assert.equal(s.people.a.streak, 13);
  assert.equal(s.people.a.run, 1);
  assert.deepEqual(s.people.a.lastMonth, { month: '2026-12', best: 12, days: 12 });
});

test('family streak needs everyone with chores to finish, and ignores shields', async () => {
  const { advanceTo } = await import('../src/streaks.js');
  const people = [{ id: 'a' }, { id: 'b' }];
  const chores = [
    { id: 'c1', freq: 'daily', people: ['a'], start: '2027-01-01' },
    { id: 'c2', freq: 'daily', people: ['b'], start: '2027-01-01' },
  ];
  const done = {
    '2027-01-01': { c1: 1, c2: 1 },
    '2027-01-02': { c1: 1, c2: 1 },
    '2027-01-03': { c1: 1 },
    '2027-01-04': { c1: 1, c2: 1 },
  };
  // b earns a shield on day 1, so b's own streak survives day 3, but the family's doesn't.
  const earned = (d, pid) => (d === '2027-01-01' && pid === 'b' ? 1 : 0);
  const st = await advanceTo({ through: '', people: {} }, chores, people, '2027-01-04', async (d) => done[d], earned);
  assert.equal(st.family.streak, 1);
  assert.equal(st.family.best, 2);
  assert.equal(st.family.hist['2027-01-03'], 'm');
  assert.equal(st.people.b.streak, 3);
  assert.equal(st.people.b.hist['2027-01-03'], 's');
});

test('a shared chore checked by one person counts for everyone on it', async () => {
  const { dayStatus } = await import('../src/streaks.js');
  const shared = [{ id: 'k', title: 'Clean the kitchen', people: ['a', 'b'], freq: 'daily' }];
  const each = [{ id: 't', title: 'Brush teeth', people: ['a', 'b'], freq: 'daily', each: true }];
  assert.deepEqual(dayStatus(shared, { k: { by: 'a' } }, 'b', '2026-12-28'), { due: 1, done: 1 });
  // A per-person check saved before the chore was shared still counts for everyone.
  assert.deepEqual(dayStatus(shared, { 'k:a': { by: 'a' } }, 'b', '2026-12-28'), { due: 1, done: 1 });
  assert.deepEqual(dayStatus(each, { 't:a': { by: 'a' } }, 'a', '2026-12-28'), { due: 1, done: 1 });
  assert.deepEqual(dayStatus(each, { 't:a': { by: 'a' } }, 'b', '2026-12-28'), { due: 1, done: 0 });
});

test('paused days (a trip) neither grow nor break a streak, for people or the family', async () => {
  // a finishes the 20th to 22nd, is away the 23rd to 25th doing nothing, then finishes the 26th and 27th.
  const done = {
    '2026-12-20': { c1: {} }, '2026-12-21': { c1: {}, c2: {} }, '2026-12-22': { c1: {} },
    '2026-12-26': { c1: {} }, '2026-12-27': { c1: {} },
  };
  const isPaused = pausedBy([{ start: '2026-12-24', end: '2026-12-25' }], ['2026-12-23']);
  const s = await advanceTo({ through: '', people: {} }, chores, people, '2026-12-27', async (d) => done[d], () => 0, 400, isPaused);
  assert.equal(s.people.a.streak, 5);
  assert.equal(s.people.a.hist['2026-12-24'], 'p');
  assert.equal(s.family.hist['2026-12-23'], 'p');
  assert.equal(s.family.streak, 5);
});
