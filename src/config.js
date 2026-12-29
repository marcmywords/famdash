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

// The wall frames. Each has its own layout; its picture address names it with ?f=.
export function framesOf(cfg) {
  if (Array.isArray(cfg.frames) && cfg.frames.length) return cfg.frames;
  const old = cfg.frame || {};
  return [
    { id: 'kitchen', name: 'Kitchen', orient: old.orient || 'portrait', mode: old.mode || 'calendar', view: 'family' },
    { id: 'upstairs', name: 'Upstairs', orient: 'portrait', mode: 'calendar', view: 'family' },
  ];
}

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
    frames: framesOf(cfg),
    trips: cfg.trips || [],
    tripOverrides: cfg.tripOverrides || {},
    packDays: cfg.packDays ?? 7,
    pauseOnTrips: cfg.pauseOnTrips !== false,
    streakPauses: cfg.streakPauses || [],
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
    const used = new Set();
    next.calendars = input.calendars.slice(0, 12).map((c, i) => {
      // A calendar keeps its id when renamed; a new one gets an id from its name, made unique.
      let id = slug(c.id || c.name) || `cal${i}`;
      if (!c.id) while (used.has(id) || cfg.calendars.some((x) => x.id === id)) id += '2';
      while (used.has(id)) id += '2';
      used.add(id);
      const old = cfg.calendars.find((x) => x.id === id);
      let url = typeof c.url === 'string' ? c.url.trim() : '';
      if (!url && old && !c.clearUrl) url = old.url;
      url = url.replace(/^webcal:\/\//i, 'https://');
      if (url && !/^https:\/\/[^\s/]+\.[^\s/]+\/\S*$/i.test(url)) {
        throw new Error(`The address for ${c.name || 'a calendar'} doesn't look like an iCal web address. It should start with https:// or webcal://.`);
      }
      return {
        id,
        name: String(c.name || '').trim().slice(0, 30) || `Calendar ${i + 1}`,
        people: Array.isArray(c.people) && c.people.length ? c.people.map(String) : ['all'],
        color: /^#[0-9a-f]{6}$/i.test(c.color || '') ? c.color.toLowerCase() : '',
        url,
      };
    });
  }
  if (typeof input.prize === 'string' && /^\d{4}-\d{2}$/.test(input.prizeMonth || '')) {
    const prizes = { ...(cfg.prizes || {}), [input.prizeMonth]: input.prize.trim().slice(0, 80) };
    next.prizes = Object.fromEntries(Object.entries(prizes).sort().slice(-6));
  }
  if (Array.isArray(input.frames)) {
    const ids = new Set();
    next.frames = input.frames.slice(0, 4).map((f, i) => {
      let id = slug(f.id || f.name) || `frame${i + 1}`;
      while (ids.has(id)) id += '2';
      ids.add(id);
      const view = f.view === 'everyone' || next.people.some((p) => p.id === f.view) ? f.view : 'family';
      return {
        id, name: String(f.name || '').trim().slice(0, 20) || `Frame ${i + 1}`,
        orient: f.orient === 'landscape' ? 'landscape' : 'portrait',
        mode: f.mode === 'photo' ? 'photo' : 'calendar', view,
      };
    });
  }
  if (Array.isArray(input.trips)) next.trips = cleanTrips(input.trips);
  if (input.tripOverrides) next.tripOverrides = cleanOverrides(input.tripOverrides);
  if (input.pauseOnTrips != null) next.pauseOnTrips = Boolean(input.pauseOnTrips);
  if (Array.isArray(input.streakPauses)) {
    const ymd = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : '');
    next.streakPauses = input.streakPauses.map((r) => ({ start: ymd(r.start), end: ymd(r.end) || ymd(r.start) }))
      .filter((r) => r.start && r.end >= r.start).slice(0, 20);
  }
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
