import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeSettings } from '../src/config.js';

const base = () => ({
  familyName: 'Us',
  people: [{ id: 'a', name: 'A', color: 'blue' }],
  calendars: [
    { id: 'family', name: 'Family', people: ['all'], url: 'https://calendar.google.com/calendar/ical/x/y/basic.ics' },
    { id: 'sports', name: 'Boys Sports', people: ['all'], url: '' },
  ],
});

test('adding, renaming and removing calendars keeps secret addresses where they belong', () => {
  const cfg = base();
  const next = mergeSettings(cfg, {
    calendars: [
      { id: 'family', name: 'Our Family' }, // renamed, address kept
      { name: 'Family', url: 'webcal://example.com/team.ics', people: ['a'] }, // new, same name
    ],
  });
  assert.equal(next.calendars.length, 2);
  assert.equal(next.calendars[0].id, 'family');
  assert.equal(next.calendars[0].name, 'Our Family');
  assert.equal(next.calendars[0].url, cfg.calendars[0].url);
  assert.notEqual(next.calendars[1].id, 'family');
  assert.equal(next.calendars[1].url, 'https://example.com/team.ics');
  assert.deepEqual(next.calendars[1].people, ['a']);
  assert.throws(() => mergeSettings(cfg, { calendars: [{ name: 'Bad', url: 'not a link' }] }));
});
