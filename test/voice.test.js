import test from 'node:test';
import assert from 'node:assert/strict';
import { parseWhen, splitTitle, listWords } from '../src/voice.js';

test('when phrases', () => {
  assert.deepEqual(parseWhen('today', '2026-12-28'), { freq: 'once', date: '2026-12-28' });
  assert.deepEqual(parseWhen('tomorrow', '2026-12-28'), { freq: 'once', date: '2026-12-29' });
  assert.deepEqual(parseWhen('Saturday', '2026-12-28'), { freq: 'once', date: '2027-01-02' });
  assert.deepEqual(parseWhen('every saturday', '2026-12-28'), { freq: 'weekly', days: [6] });
  assert.deepEqual(parseWhen('every other Sunday', '2026-12-28'), { freq: 'biweekly', days: [0], start: '2026-12-28' });
  assert.deepEqual(parseWhen('every day', '2026-12-28'), { freq: 'weekly', days: [0, 1, 2, 3, 4, 5, 6] });
});

test('title with a trailing when', () => {
  assert.deepEqual(splitTitle('feed the dog tomorrow'), { title: 'feed the dog', when: 'tomorrow' });
  assert.deepEqual(splitTitle('Take out trash every Tuesday.'), { title: 'Take out trash', when: 'every Tuesday' });
  assert.deepEqual(splitTitle('clean room'), { title: 'clean room', when: '' });
});

test('spoken lists', () => {
  assert.equal(listWords(['a', 'b', 'c']), 'a, b and c');
});

import { matchChores, parseView, currentView } from '../src/voice.js';

test('a spoken chore finds its title, and close calls come back as choices', () => {
  const chores = [{ title: 'Unload dishwasher' }, { title: 'Clean the kitchen' }, { title: 'Clean out lunchbox & hang backpack' }, { title: 'Vacuum' }];
  assert.deepEqual(matchChores('the dishes', chores).map((c) => c.title), ['Unload dishwasher']);
  assert.deepEqual(matchChores('vacuuming', chores).map((c) => c.title), ['Vacuum']);
  assert.deepEqual(matchChores('clean the kitchen', chores).map((c) => c.title), ['Clean the kitchen']);
  assert.equal(matchChores('clean', chores).length, 2);
  assert.equal(matchChores('feed the cat', chores).length, 0);
});

test('Siri view words', () => {
  const cfg = { people: [{ id: 'connor', name: 'Connor' }, { id: 'marc', name: 'Marc' }] };
  assert.deepEqual(parseView(cfg, null, 'the full dashboard'), { view: 'full' });
  assert.deepEqual(parseView(cfg, null, 'family'), { view: 'full' });
  assert.deepEqual(parseView(cfg, { id: 'marc' }, 'my dashboard'), { view: 'person', person: 'marc' });
  assert.deepEqual(parseView(cfg, null, "Connor's dashboard"), { view: 'person', person: 'connor' });
  assert.deepEqual(parseView(cfg, null, 'the photo'), { view: 'photo' });
  assert.ok(parseView(cfg, null, 'my dashboard').error);
  assert.deepEqual(currentView({ view: 'person', person: 'marc', until: 10, back: 'full' }, 20), { view: 'full' });
  assert.deepEqual(currentView({ view: 'person', person: 'marc', until: 30 }, 20), { view: 'person', person: 'marc' });
});
