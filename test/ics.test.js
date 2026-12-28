import test from 'node:test';
import assert from 'node:assert/strict';
import { eventsInWindow } from '../src/ics.js';

const ICS = `BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VEVENT
UID:single
DTSTART;TZID=America/Los_Angeles:20261229T170000
DTEND;TZID=America/Los_Angeles:20261229T183000
SUMMARY:Basketball practice
LOCATION:Middle School\\, Gym
DESCRIPTION:Bring water\\nand shoes
END:VEVENT
BEGIN:VEVENT
UID:allday
DTSTART;VALUE=DATE:20261231
DTEND;VALUE=DATE:20270102
SUMMARY:New Year trip
END:VEVENT
BEGIN:VEVENT
UID:weekly
DTSTART:20261201T020000Z
DTEND:20261201T030000Z
RRULE:FREQ=WEEKLY;BYDAY=TU,TH;UNTIL=20270131T000000Z
EXDATE:20261231T020000Z
SUMMARY:Swim
END:VEVENT
BEGIN:VEVENT
UID:weekly
RECURRENCE-ID:20261229T020000Z
DTSTART:20261229T030000Z
DTEND:20261229T040000Z
SUMMARY:Swim (moved)
END:VEVENT
BEGIN:VEVENT
UID:monthly
DTSTART;TZID=America/Los_Angeles:20260103T090000
DTEND;TZID=America/Los_Angeles:20260103T100000
RRULE:FREQ=MONTHLY;BYDAY=1SA
SUMMARY:Pancakes
END:VEVENT
BEGIN:VEVENT
UID:bday
DTSTART;VALUE=DATE:20100101
DTEND;VALUE=DATE:20100102
RRULE:FREQ=YEARLY
SUMMARY:Birthday
END:VEVENT
BEGIN:VEVENT
UID:gone
DTSTART:20261230T200000Z
DTEND:20261230T210000Z
STATUS:CANCELLED
SUMMARY:Cancelled thing
END:VEVENT
BEGIN:VEVENT
UID:count
DTSTART;TZID=America/Los_Angeles:20261226T080000
DTEND;TZID=America/Los_Angeles:20261226T090000
RRULE:FREQ=DAILY;COUNT=4
SUMMARY:Camp
END:VEVENT
END:VCALENDAR`;

test('window of events', () => {
  const evs = eventsInWindow(ICS, { tz: 'America/Los_Angeles', fromDate: '2026-12-28', toDate: '2027-01-04', calendarId: 'c' });
  const list = evs.map((e) => `${e.startDate} ${e.title}`);
  assert.deepEqual(list, [
    '2026-12-28 Camp',
    '2026-12-28 Swim (moved)',
    '2026-12-29 Camp',
    '2026-12-29 Basketball practice',
    '2026-12-31 New Year trip',
    '2027-01-01 Birthday',
    '2027-01-02 Pancakes',
  ]);
  const bb = evs.find((e) => e.title === 'Basketball practice');
  assert.equal(bb.start, '2026-12-30T01:00:00.000Z');
  assert.equal(bb.location, 'Middle School, Gym');
  assert.equal(bb.description, 'Bring water\nand shoes');
  const trip = evs.find((e) => e.title === 'New Year trip');
  assert.equal(trip.allDay, true);
  assert.equal(trip.endDate, '2027-01-01');
});
