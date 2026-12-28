import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanTrips, detectTrips, allTrips, nextTrip } from '../src/trips.js';

const ev = (title, startDate, endDate = startDate, allDay = true) => ({ title, startDate, endDate, allDay });

test('bookings that touch become one trip, others are left out', () => {
  const evs = [
    ev('Flight to Phoenix (AS 612)', '2027-03-20', '2027-03-20', false),
    ev('Stay at Hilton Scottsdale', '2027-03-20', '2027-03-23'),
    ev('Stay at Sedona Rouge', '2027-03-24', '2027-03-26'),
    ev('Flight to Portland', '2027-03-26', '2027-03-26', false),
    ev('Marc PTO', '2027-01-04', '2027-01-08'),
    ev('Dentist', '2027-01-05'),
    ev('Sunriver trip', '2027-06-10', '2027-06-14'),
  ];
  const trips = detectTrips(evs);
  assert.equal(trips.length, 2);
  assert.deepEqual([trips[0].start, trips[0].end, trips[0].bookings, trips[0].autoName], ['2027-03-20', '2027-03-26', 4, 'Phoenix']);
  assert.equal(trips[1].autoName, 'Sunriver trip');
});

test('only the next visible trip counts down, with a week heads-up', () => {
  const found = [{ key: '2027-01-02', start: '2027-01-02', end: '2027-01-04', autoName: 'Seattle' }, { key: '2027-03-20', start: '2027-03-20', end: '2027-03-26', autoName: 'Phoenix' }];
  const manual = cleanTrips([{ name: 'Grandma', start: '2027-02-10' }]);
  let list = allTrips(found, manual, { '2027-03-20': { name: 'Spring break' } });
  assert.equal(nextTrip(list, '2026-12-28', 7).name, 'Seattle');
  assert.equal(nextTrip(list, '2026-12-28', 7).phase, 'pack');
  list = allTrips(found, manual, { '2027-01-02': { hidden: true }, '2027-03-20': { name: 'Spring break' } });
  assert.equal(nextTrip(list, '2026-12-28', 7).name, 'Grandma');
  assert.equal(nextTrip(list, '2027-02-11', 7).name, 'Spring break');
  assert.equal(nextTrip(list, '2027-03-22', 7).phase, 'during');
});

test('a camping road trip with state parks and a van rental is one trip', () => {
  const ev = (title, s, e) => ({ title, startDate: s, endDate: e, allDay: true });
  const trips = detectTrips([
    ev('Outdoorsy Van Rental: Toto', '2027-03-20', '2027-03-28'),
    ev('Juniper Campground', '2027-03-20', '2027-03-21'),
    ev('Cochiti Campground', '2027-03-21', '2027-03-22'),
    ev('Homolovi State Park', '2027-03-22', '2027-03-23'),
    ev('Mather Campground', '2027-03-23', '2027-03-25'),
    ev('Stay at Hyatt Regency Tamaya', '2027-03-25', '2027-03-26'),
    ev('Oliver Lee Memorial State Park', '2027-03-26', '2027-03-27'),
    ev('Brantley Lake State Park', '2027-03-27', '2027-03-28'),
    ev('Soccer at Heritage Park', '2027-03-30', '2027-03-30'),
  ]);
  assert.equal(trips.length, 1);
  assert.equal(trips[0].start, '2027-03-20');
  assert.equal(trips[0].end, '2027-03-28');
  assert.equal(trips[0].bookings, 8);
});
