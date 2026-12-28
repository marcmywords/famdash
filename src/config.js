// Family settings kept in KV under "config". Calendar addresses never leave the server:
// the browser only sees whether one is set.

export const DEFAULT_CONFIG = {
  people: [
    // Real names live in KV (Settings page), not in this public repo.
    { id: 'p1', name: 'Parent 1', color: 'blue', avatar: '' },
    { id: 'p2', name: 'Parent 2', color: 'red', avatar: '' },
    { id: 'p3', name: 'Kid 1', color: 'green', avatar: '' },
    { id: 'p4', name: 'Kid 2', color: 'yellow', avatar: '' },
  ],
  calendars: [
    { id: 'family', name: 'Family', people: ['all'], url: '' },
    { id: 'parent1', name: 'Parent 1', people: ['p1'], url: '' },
  ],
};

import { cleanAlbumUrl } from './photos.js';
import { cleanTrips, cleanOverrides } from './trips.js';

export const PHOTO_SECONDS = [15, 30, 60, 120, 300];

export const COLORS = ['blue', 'red', 'green', 'yellow', 'orange', 'purple', 'black'];

export async function loadConfig(env) {
  const raw = await env.FAMDASH.get('config', 'json');
  const cfg = raw || structuredClone(DEFAULT_CONFIG);
  cfg.people ||= structuredClone(DEFAULT_CONFIG.people);
  cfg.calendars ||= [];
  return cfg;
}

export function publicConfig(cfg) {
  return {
    familyName: cfg.familyName || 'Our Family',
    people: cfg.people,
    calendars: cfg.calendars.map(({ url, ...c }) => ({ ...c, connected: Boolean(url) })),
    prizes: cfg.prizes || {},
    frame: { orient: (cfg.frame && cfg.frame.orient) || 'portrait', mode: (cfg.frame && cfg.frame.mode) || 'calendar' },
    trips: cfg.trips || [],
    tripOverrides: cfg.tripOverrides || {},
    packDays: cfg.packDays ?? 7,
    photos: { album: (cfg.photos && cfg.photos.album) || '', seconds: (cfg.photos && cfg.photos.seconds) || 60 },
  };
}

const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24);

export function mergeSettings(cfg, input) {
  const next = structuredClone(cfg);
  if (typeof input.familyName === 'string') next.familyName = input.familyName.trim().slice(0, 40) || 'Our Family';
  if (Array.isArray(input.people)) {
    next.people = input.people.slice(0, 8).map((p, i) => ({
      id: slug(p.id || p.name) || `p${i}`,
      name: String(p.name || '').trim().slice(0, 20) || `Person ${i + 1}`,
      color: COLORS.includes(p.color) ? p.color : COLORS[i % COLORS.length],
      avatar: typeof p.avatar === 'string' ? [...p.avatar].slice(0, 2).join('') : '',
      photo: Boolean((cfg.people.find((o) => o.id === slug(p.id || p.name)) || {}).photo),
    }));
  }
  if (Array.isArray(input.calendars)) {
    next.calendars = input.calendars.slice(0, 12).map((c, i) => {
      const id = slug(c.id || c.name) || `cal${i}`;
      const old = cfg.calendars.find((x) => x.id === id);
      let url = typeof c.url === 'string' ? c.url.trim() : '';
      if (!url && old && !c.clearUrl) url = old.url;
      url = url.replace(/^webcal:\/\//i, 'https://');
      if (url && !/^https:\/\/calendar\.google\.com\/calendar\/ical\/[^/]+\/[^/]+\/basic\.ics$/.test(url)) {
        throw new Error(`The address for ${c.name || 'a calendar'} doesn't look like a Google Calendar iCal address ending in basic.ics.`);
      }
      return {
        id,
        name: String(c.name || '').trim().slice(0, 30) || `Calendar ${i + 1}`,
        people: Array.isArray(c.people) && c.people.length ? c.people.map(String) : ['all'],
        url,
      };
    });
  }
  if (typeof input.prize === 'string' && /^\d{4}-\d{2}$/.test(input.prizeMonth || '')) {
    const prizes = { ...(cfg.prizes || {}), [input.prizeMonth]: input.prize.trim().slice(0, 80) };
    next.prizes = Object.fromEntries(Object.entries(prizes).sort().slice(-6));
  }
  if (input.frame && typeof input.frame === 'object') {
    next.frame = { orient: input.frame.orient === 'landscape' ? 'landscape' : 'portrait', mode: input.frame.mode === 'photo' ? 'photo' : 'calendar' };
  }
  if (Array.isArray(input.trips)) next.trips = cleanTrips(input.trips);
  if (input.tripOverrides) next.tripOverrides = cleanOverrides(input.tripOverrides);
  if (input.packDays != null) next.packDays = Math.min(14, Math.max(0, Math.round(Number(input.packDays)) || 0));
  if (input.photos && typeof input.photos === 'object') {
    const secs = Number(input.photos.seconds);
    next.photos = {
      album: cleanAlbumUrl(input.photos.album),
      seconds: PHOTO_SECONDS.includes(secs) ? secs : 60,
    };
  }
  return next;
}
