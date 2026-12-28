import test from 'node:test';
import assert from 'node:assert/strict';
import { streaksThrough } from '../src/streaks.js';

const people = [{ id: 'a' }, { id: 'b' }];
// a: every day. b: Mondays and Wednesdays only (2026-12-21 is a Monday).
const chores = [
  { id: 'c1', title: 'Dishes', people: ['a'], freq: 'daily', start: '2026-12-20' },
  { id: 'c2', title: 'Trash', people: ['b'], freq: 'weekly', days: [1, 3], start: '2026-12-20' },
  { id: 'c3', title: 'Feed dog', people: ['a', 'b'], freq: 'weekly', days: [3], start: '2026-12-20' },
];

test('streak counts full days, skips empty days, stops at a missed one', async () => {
  const done = {
    '2026-12-27': { c1: {} },
    '2026-12-26': { c1: {} },
    '2026-12-25': {},                                  // a missed
    '2026-12-24': { c1: {} },
    '2026-12-23': { c1: {}, c2: {}, 'c3:a': {}, 'c3:b': {} },
    '2026-12-21': { c1: {}, c2: {} },
  };
  const s = await streaksThrough(chores, people, '2026-12-27', async (d) => done[d]);
  assert.equal(s.a, 2);   // 27, 26, then 25 missed
  assert.equal(s.b, 2);   // b had nothing 24-27, then 23 full, 22 empty, 21 full, 20 (Sun) empty
});

test('no chores means no streak', async () => {
  const s = await streaksThrough([], people, '2026-12-27', async () => ({}));
  assert.deepEqual(s, { a: 0, b: 0 });
});
