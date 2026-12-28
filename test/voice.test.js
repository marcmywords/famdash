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
