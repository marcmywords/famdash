// Trip countdown. Trips are found in the connected calendars: hotel stays, flights and
// trip-like events. Bookings that overlap or sit within a day of each other count as one
// trip, so a spring break with three hotels and two flights is one countdown.
// Settings can rename or hide a found trip, or add one by hand. Only the next trip shows,
// with a packing heads-up packDays before it.

import { addDays, daysBetween } from './dates.js';

const YMD = /^\d{4}-\d{2}-\d{2}$/;
export const TRAVEL = /\b(stay at|hotel|inn|resort|lodge|airbnb|vrbo|motel|suites|check-?in|flight|flights|fly|airlines?|trip|vacation|vacay|getaway|cruise|camping|campground|campsite|state park|national park|national forest|rv park|koa|hipcamp|glamping|outdoorsy|(?:car|van|rv|camper) rental|rental (?:car|van)|road ?trip|spring break|disney|cabin)\b/i;
const NAMEY = /\b(trip|vacation|vacay|spring break|getaway|cruise|camping|road ?trip|disney)\b/i;

export function cleanTrips(input) {
  if (!Array.isArray(input)) return [];
  return input.slice(0, 20).map((t, i) => {
    const name = String(t.name || '').trim().slice(0, 40);
    const start = YMD.test(t.start || '') ? t.start : '';
    let end = YMD.test(t.end || '') ? t.end : '';
    if (!name || !start) return null;
    if (end && end < start) end = '';
    return { id: String(t.id || `t${Date.now().toString(36)}${i}`).replace(/[^\w-]/g, '').slice(0, 24), name, start, end };
  }).filter(Boolean).sort((a, b) => (a.start < b.start ? -1 : 1));
}

export function cleanOverrides(input) {
  const out = {};
  if (!input || typeof input !== 'object') return out;
  for (const [k, v] of Object.entries(input).slice(0, 40)) {
    if (!YMD.test(k) || !v || typeof v !== 'object') continue;
    const name = String(v.name || '').trim().slice(0, 40);
    if (name || v.hidden) out[k] = { name, hidden: Boolean(v.hidden) };
  }
  return out;
}

function tripName(evs) {
  const named = evs.find((e) => NAMEY.test(e.title || ''));
  if (named) return named.title.trim();
  const flight = evs.map((e) => /flight to ([^(,]+)/i.exec(e.title || '')).find(Boolean);
  if (flight) return flight[1].trim();
  const stay = evs.map((e) => /stay at (.+)/i.exec(e.title || '')).find(Boolean);
  if (stay) return stay[1].trim();
  return String(evs[0].title || 'Trip').trim();
}

// Group travel-looking events into trips.
export function detectTrips(events) {
  const travel = events.filter((e) => TRAVEL.test(e.title || '') && !/\b(PTO|out of office|OOO)\b/i.test(e.title || ''))
    .sort((a, b) => (a.startDate < b.startDate ? -1 : a.startDate > b.startDate ? 1 : 0));
  const trips = [];
  for (const e of travel) {
    const last = trips[trips.length - 1];
    if (last && e.startDate <= addDays(last.end, 1)) {
      last.events.push(e);
      if (e.endDate > last.end) last.end = e.endDate;
    } else {
      trips.push({ start: e.startDate, end: e.endDate, events: [e] });
    }
  }
  return trips.map((t) => ({ key: t.start, start: t.start, end: t.end > t.start ? t.end : '', autoName: tripName(t.events).slice(0, 40), bookings: t.events.length }));
}

export function allTrips(detected, manual, overrides) {
  const found = detected.map((t) => {
    const o = (overrides || {})[t.key] || {};
    return { ...t, name: o.name || t.autoName, hidden: Boolean(o.hidden), found: true };
  });
  return found.concat((manual || []).map((t) => ({ ...t, key: t.id, found: false })))
    .sort((a, b) => (a.start < b.start ? -1 : 1));
}

export function nextTrip(trips, today, packDays = 7) {
  const t = (trips || []).find((x) => !x.hidden && (x.end || x.start) >= today);
  if (!t) return null;
  const days = daysBetween(today, t.start);
  let phase = 'ahead';
  if (days <= 0) phase = 'during';
  else if (days <= packDays) phase = 'pack';
  return { name: t.name, start: t.start, end: t.end, days, phase, packDays };
}
