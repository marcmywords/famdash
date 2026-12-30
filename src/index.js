// famdash: one Cloudflare Worker that serves the dashboard and its data.
import appHtml from '../public/app.html';
import appCss from '../public/app.css';
import appJs from '../public/app.js';
import iconSvg from '../public/icon.svg';
import favicon32 from '../public/icons/favicon-32.png';
import appleTouch from '../public/icons/apple-touch-icon.png';
import icon192 from '../public/icons/icon-192.png';
import icon512 from '../public/icons/icon-512.png';
import iconMask512 from '../public/icons/icon-maskable-512.png';
const ICON_PNGS = { '/icons/favicon-32.png': favicon32, '/apple-touch-icon.png': appleTouch, '/icons/apple-touch-icon.png': appleTouch, '/icons/icon-192.png': icon192, '/icons/icon-512.png': icon512, '/icons/icon-maskable-512.png': iconMask512 };
import iconPreview from '../public/icon-preview.html';
import { todayIn, addDays, range, daysBetween } from './dates.js';
import { eventsInWindow } from './ics.js';
import { getWeather } from './weather.js';
import { getMeals, mealsForDates } from './meals.js';
import { choresFor, cleanChore, describe } from './chores.js';
import { loadConfig, publicConfig, mergeSettings } from './config.js';
import { getAlbum } from './photos.js';
import { getStreaks, pausedBy, MAX_SHIELDS } from './streaks.js';
import { nextTrip, detectTrips, allTrips } from './trips.js';
import { renderFrame, renderFramePng } from './frame.js';
import { ICONS, iconFor } from './choreicons.js';
import { weatherSvg, weatherLine, FORK_LINE } from './icons.js';
import { handleVoice, voiceKeyOk, localEvents, voiceCalendars, currentView } from './voice.js';

// A short version tag so every screen loads new styles and scripts after a deploy.
const VER = (() => {
  let h = 0;
  for (const ch of appCss + appJs) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return (h >>> 0).toString(36);
})();
const APP_HTML = appHtml.replace('/app.css', `/app.css?v=${VER}`).replace('/app.js', `/app.js?v=${VER}`);

const memo = new Map(); // per-isolate cache: key -> { at, value }

// budget (optional): { left: n } shared across calls in one request. Once it's used up, a
// stale copy is served instead of refreshing, so one request never re-reads every calendar
// at once and runs out of CPU time. The next request refreshes the next one.
// same (optional): a stored value only counts as fresh when same(value) is true.
const KV_REFRESH_MS = 6 * 3600 * 1000;
async function cached(env, key, ttlSec, fn, budget, same) {
  const ok = (r) => r && Date.now() - r.at < ttlSec * 1000 && (!same || same(r.value));
  const hit = memo.get(key);
  if (ok(hit)) return hit.value;
  const stored = await env.FAMDASH.get(`cache:${key}`, 'json');
  if (ok(stored)) {
    memo.set(key, stored);
    return stored.value;
  }
  if (stored && budget) {
    if (budget.left <= 0) return stored.value;
    budget.left -= 1;
  }
  try {
    const value = await fn();
    const rec = { at: Date.now(), value };
    memo.set(key, rec);
    // KV allows 1,000 saves a day on the free plan, so the stored copy is only rewritten when
    // what came back changed, or every 6 hours to keep it from looking stale to a new isolate.
    // An unchanged refresh lives in this isolate's memory only.
    const same = stored && JSON.stringify(stored.value) === JSON.stringify(value);
    if (!same || Date.now() - stored.at > KV_REFRESH_MS) {
      await env.FAMDASH.put(`cache:${key}`, JSON.stringify(rec), { expirationTtl: 3 * 86400 });
    }
    return value;
  } catch (err) {
    if (stored) return { ...stored.value, stale: true, error: String(err.message || err) };
    throw err;
  }
}

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
});

function getKey(request, url) {
  const q = url.searchParams.get('key');
  if (q) return q;
  const h = request.headers.get('x-famdash-key');
  if (h) return h;
  const m = /(?:^|;\s*)famdash_key=([^;]+)/.exec(request.headers.get('cookie') || '');
  return m ? decodeURIComponent(m[1]) : '';
}

function keyOk(env, key) {
  if (!env.ACCESS_KEY) return true; // no key set: open (local development)
  if (!key || key.length !== env.ACCESS_KEY.length) return false;
  let diff = 0;
  for (let i = 0; i < key.length; i++) diff |= key.charCodeAt(i) ^ env.ACCESS_KEY.charCodeAt(i);
  return diff === 0;
}

const LOCKED = `<!doctype html><meta name=viewport content="width=device-width,initial-scale=1">
<title>famdash</title><body style="font-family:system-ui;display:grid;place-items:center;min-height:90vh;margin:0">
<form onsubmit="location.href='/?key='+encodeURIComponent(this.k.value);return false" style="text-align:center">
<h1 style="font-weight:600">famdash</h1><p>Enter the family key to open the dashboard.</p>
<input name=k type=password autocomplete=current-password style="font-size:18px;padding:10px;border:1px solid #999;border-radius:10px">
<button style="font-size:18px;padding:10px 16px;border-radius:10px;border:0;background:#111;color:#fff">Open</button></form>`;

async function calendarEvents(env, cfg, tz, fromDate, toDate) {
  const budget = { left: 1 };
  const results = await Promise.all(cfg.calendars.filter((c) => c.url).map(async (c) => {
    try {
      // Keyed by window length, not date, so a new day can show yesterday's copy while
      // another request does the refresh.
      const evs = await cached(env, `cal3:${c.id}:${daysBetween(fromDate, toDate)}:${c.url.length}`, 900, async () => {
        const res = await fetch(c.url, { cf: { cacheTtl: 300 } });
        if (!res.ok) throw new Error(`Google Calendar answered ${res.status} for ${c.name}`);
        return { from: fromDate, events: eventsInWindow(await res.text(), { tz, fromDate, toDate, calendarId: c.id }) };
      }, budget, (v) => v.from === fromDate);
      return { id: c.id, events: evs.events || [], error: evs.error };
    } catch (err) {
      return { id: c.id, events: [], error: String(err.message || err) };
    }
  }));
  return {
    events: results.flatMap((r) => r.events),
    errors: results.filter((r) => r.error).map((r) => ({
      calendar: (cfg.calendars.find((c) => c.id === r.id) || {}).name || r.id,
      error: /\b(403|404)\b/.test(r.error) ? 'Google refused the address. Use the calendar\'s Secret address in iCal format.' : r.error,
    })),
  };
}

function albumCached(env, album) {
  let h = 0;
  for (const ch of album) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return cached(env, `photos:${(h >>> 0).toString(36)}`, 3600, () => getAlbum(album).then((list) => ({ list })));
}
async function albumList(env) {
  const cfg = await loadConfig(env);
  if (!(cfg.photos && cfg.photos.album)) return [];
  return (await albumCached(env, cfg.photos.album)).list || [];
}

// Trips found in the calendars over the next 6 months, kept for 6 hours.
async function foundTrips(env, cfg, tz, today) {
  const sig = cfg.calendars.map((c) => `${c.id}:${(c.url || '').length}`).join(',');
  return cached(env, `trips2:${today}:${sig}`, 6 * 3600, async () => {
    const cal = await calendarEvents(env, cfg, tz, today, addDays(today, 180));
    return { list: detectTrips(cal.events) };
  }).then((r) => r.list || []);
}

export async function dashboardData(env, { days = 7 } = {}) {
  const tz = env.TZ || 'America/Los_Angeles';
  const today = todayIn(tz);
  const dates = range(today, days);
  const cfg = await loadConfig(env);
  const [cal, weather, meals, chores] = await Promise.all([
    calendarEvents(env, cfg, tz, today, addDays(today, days)),
    cached(env, 'weather2', 1800, () => getWeather(env)).catch((e) => ({ error: String(e.message || e), days: [] })),
    cached(env, 'meals2', 900, () => getMeals(env)).catch((e) => ({ error: String(e.message || e), byDow: {} })),
    env.FAMDASH.get('chores', 'json').then((c) => c || []),
  ]);
  const voiceEvents = await localEvents(env, cfg, tz, today, addDays(today, days));
  const doneEntries = await Promise.all(dates.map((d) => env.FAMDASH.get(`done:${d}`, 'json')));
  const done = Object.fromEntries(dates.map((d, i) => [d, doneEntries[i] || {}]));
  const wx = {
    ...weather,
    now: weather.now ? { ...weather.now, svg: weatherSvg(weather.now.icon, 44), line: weatherLine(weather.now.icon, 40) } : null,
    days: (weather.days || []).map((w) => ({ ...w, svg: weatherSvg(w.icon, 34), line: weatherLine(w.icon, 22) })),
    hourly: (weather.hourly || []).map((w) => ({ ...w, line: weatherLine(w.icon, 22) })),
    forkSvg: FORK_LINE,
  };
  const found = await foundTrips(env, cfg, tz, today).catch(() => []);
  // Streaks pause on days set in Settings and, unless turned off, on trip days. Trip days are
  // logged as they happen, so they still count once the trip has left the calendar.
  const tripsAll = allTrips(found, cfg.trips, cfg.tripOverrides);
  const onTrip = cfg.pauseOnTrips !== false && tripsAll.some((t) => !t.hidden && t.start <= today && today <= (t.end || t.start));
  let pauseLog = (await env.FAMDASH.get('streakpaused', 'json')) || [];
  if (onTrip && !pauseLog.includes(today)) {
    pauseLog = pauseLog.concat(today).filter((x) => x >= addDays(today, -400));
    await env.FAMDASH.put('streakpaused', JSON.stringify(pauseLog));
  }
  const isPaused = pausedBy(cfg.streakPauses, pauseLog);
  const streaks = await getStreaks(env, chores, cfg.people, today, isPaused).catch(() => ({}));
  const bonusLog = (await env.FAMDASH.get('bonuslog', 'json')) || [];
  const bonusDoneIds = new Set(bonusLog.map((e) => e.choreId));
  const pub = publicConfig(cfg);
  pub.calendars = pub.calendars.concat(voiceCalendars(cfg).map((c) => ({ ...c, connected: true, hidden: true })));
  return {
    tz, today, now: new Date().toISOString(), dates,
    ...pub,
    events: cal.events.concat(voiceEvents), calendarErrors: cal.errors,
    weather: wx, meals: mealsForDates(meals, dates),
    chores: chores.map((c) => ({ ...c, when: describe(c), iconName: iconFor(c) })),
    icons: Object.fromEntries([...new Set(chores.map((c) => iconFor(c)).concat(['sparkle', 'check-circle']))].map((n) => [n, ICONS[n]])),
    choreDays: choresFor(chores, dates),
    done, streaks, maxShields: MAX_SHIELDS,
    trip: nextTrip(tripsAll, today, cfg.packDays ?? 7),
    pausedToday: isPaused(today), pausedOnTrip: onTrip,
    display: currentView(await env.FAMDASH.get('display', 'json')),
    bonus: chores.filter((c) => c.freq === 'bonus' && (c.again || !(c.claimed || bonusDoneIds.has(c.id)))).map((c) => ({ ...c, iconName: iconFor(c) })),
    bonusToday: bonusLog.filter((e) => e.date === today),
  };
}

async function readBody(request) {
  try { return await request.json(); } catch { throw new Error('Expected JSON.'); }
}

async function api(request, env, url) {
  const path = url.pathname;
  if (path === '/api/dashboard' && request.method === 'GET') {
    return json(await dashboardData(env, { days: Math.min(14, Math.max(1, Number(url.searchParams.get('days')) || 7)) }));
  }
  if (path === '/api/chore-icons' && request.method === 'GET') {
    return json(ICONS);
  }
  if (path === '/api/chores' && request.method === 'GET') {
    return json(((await env.FAMDASH.get('chores', 'json')) || []).map((c) => ({ ...c, iconName: iconFor(c) })));
  }
  if (path === '/api/chores' && request.method === 'POST') {
    const body = await readBody(request);
    const list = (await env.FAMDASH.get('chores', 'json')) || [];
    const tz = env.TZ || 'America/Los_Angeles';
    const chore = cleanChore({ start: todayIn(tz), ...body }, body.id && list.some((c) => c.id === body.id) ? body.id : undefined);
    const i = list.findIndex((c) => c.id === chore.id);
    if (i >= 0 && list[i].claimed && chore.freq === 'bonus' && !chore.again && !body.reopen) chore.claimed = list[i].claimed;
    if (i >= 0) list[i] = chore; else list.push(chore);
    await env.FAMDASH.put('chores', JSON.stringify(list));
    return json(chore);
  }
  const del = /^\/api\/chores\/([\w-]+)$/.exec(path);
  if (del && request.method === 'DELETE') {
    const list = ((await env.FAMDASH.get('chores', 'json')) || []).filter((c) => c.id !== del[1]);
    await env.FAMDASH.put('chores', JSON.stringify(list));
    return json({ ok: true });
  }
  if (path === '/api/done' && request.method === 'POST') {
    const { date, id, done, by } = await readBody(request);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '') || !id) return json({ error: 'date and id are needed' }, 400);
    const key = `done:${date}`;
    const cur = (await env.FAMDASH.get(key, 'json')) || {};
    if (done) cur[id] = { by: String(by || ''), at: new Date().toISOString() };
    else {
      // Unchecking a shared job clears it for everyone, including per-person checks saved before it was shared.
      delete cur[id];
      if (!String(id).includes(':')) for (const k of Object.keys(cur)) if (k.startsWith(id + ':')) delete cur[k];
    }
    await env.FAMDASH.put(key, JSON.stringify(cur), { expirationTtl: 400 * 86400 });
    return json(cur);
  }
  if (path === '/api/bonus' && request.method === 'POST') {
    const { choreId, pid } = await readBody(request);
    const [chores, cfg, log] = await Promise.all([env.FAMDASH.get('chores', 'json'), loadConfig(env), env.FAMDASH.get('bonuslog', 'json')]);
    const chore = (chores || []).find((c) => c.id === choreId && c.freq === 'bonus');
    if (!chore) return json({ error: 'That bonus job is gone.' }, 404);
    if (!cfg.people.some((p) => p.id === pid)) return json({ error: 'Pick who did it.' }, 400);
    const list = log || [];
    if (!chore.again && chore.claimed) return json({ error: 'Someone already did that one.' }, 409);
    const today = todayIn(env.TZ || 'America/Los_Angeles');
    if (!chore.again) {
      // A one-time bonus job leaves the bucket for good once it's done.
      chore.claimed = { pid, date: today };
      await env.FAMDASH.put('chores', JSON.stringify(chores));
    }
    list.push({ id: 'b' + Date.now().toString(36), choreId: chore.id, title: chore.title, pid, date: today, at: new Date().toISOString() });
    const keep = addDays(today, -120);
    await env.FAMDASH.put('bonuslog', JSON.stringify(list.filter((e) => e.date >= keep)));
    return json({ ok: true });
  }
  const bdel = /^\/api\/bonus\/([\w-]+)$/.exec(path);
  if (bdel && request.method === 'DELETE') {
    const today = todayIn(env.TZ || 'America/Los_Angeles');
    const list = (await env.FAMDASH.get('bonuslog', 'json')) || [];
    const gone = list.find((e) => e.id === bdel[1] && e.date === today);
    const next = list.filter((e) => e !== gone);
    await env.FAMDASH.put('bonuslog', JSON.stringify(next));
    if (gone) {
      const chores = (await env.FAMDASH.get('chores', 'json')) || [];
      const c = chores.find((x) => x.id === gone.choreId);
      if (c && c.claimed) { delete c.claimed; await env.FAMDASH.put('chores', JSON.stringify(chores)); }
    }
    return json({ ok: true });
  }
  const av = /^\/api\/photo\/([\w-]+)$/.exec(path);
  if (av && request.method === 'GET') {
    const { value, metadata } = await env.FAMDASH.getWithMetadata(`photo:${av[1]}`, 'arrayBuffer');
    if (!value) return new Response('No photo', { status: 404 });
    return new Response(value, { headers: { 'content-type': metadata?.type || 'image/jpeg', 'cache-control': 'private, max-age=3600' } });
  }
  if (av && request.method === 'PUT') {
    const type = request.headers.get('content-type') || '';
    if (!/^image\/(jpeg|png|webp)$/.test(type)) return json({ error: 'Send a JPEG, PNG or WebP picture.' }, 400);
    const buf = await request.arrayBuffer();
    if (buf.byteLength > 1_500_000) return json({ error: 'That picture is over 1.5 MB.' }, 400);
    const cfg = await loadConfig(env);
    const person = cfg.people.find((p) => p.id === av[1]);
    if (!person) return json({ error: 'No such person' }, 404);
    await env.FAMDASH.put(`photo:${av[1]}`, buf, { metadata: { type } });
    person.photo = true;
    await env.FAMDASH.put('config', JSON.stringify(cfg));
    return json(publicConfig(cfg));
  }
  if (path === '/api/photo-thumb' && request.method === 'GET') {
    // A tiny same-site copy of an album photo, so the browser can look at it to choose a crop.
    let src;
    try { src = new URL(url.searchParams.get('u') || ''); } catch { return json({ error: 'Bad photo' }, 400); }
    if (src.protocol !== 'https:' || src.hostname !== 'lh3.googleusercontent.com' || src.search || !/^\/(pw\/)?[A-Za-z0-9_-]+$/.test(src.pathname)) return json({ error: 'Bad photo' }, 400);
    // w: a bigger copy when asked for one
    const w = Math.min(2560, Math.max(0, Math.round(Number(url.searchParams.get('w')) || 0)));
    const res = await fetch(`${src.toString()}${w >= 96 ? `=w${w}` : '=w96-h96'}`, { cf: { cacheTtl: 86400 } });
    if (!res.ok) return new Response('Not found', { status: 404 });
    return new Response(res.body, { headers: { 'content-type': res.headers.get('content-type') || 'image/jpeg', 'cache-control': 'private, max-age=86400' } });
  }
  if (path === '/api/photos' && request.method === 'GET') {
    const cfg = await loadConfig(env);
    if (!(cfg.photos && cfg.photos.album)) return json({ photos: [], album: false });
    if (url.searchParams.get('check') === '1') {
      // Fresh fetch with the hops listed (hosts and status codes only), for troubleshooting.
      const trace = [];
      try {
        const list = await getAlbum(cfg.photos.album, trace);
        return json({ ok: true, count: list.length, trace });
      } catch (e) {
        return json({ ok: false, error: String(e.message || e), trace, peek: e.peek });
      }
    }
    try {
      const got = await albumCached(env, cfg.photos.album);
      return json({ photos: got.list || [], album: true, error: got.error });
    } catch (e) {
      return json({ photos: [], album: true, error: String(e.message || e) });
    }
  }
  if (path === '/api/trips' && request.method === 'GET') {
    const cfg = await loadConfig(env);
    const tz = env.TZ || 'America/Los_Angeles';
    const today = todayIn(tz);
    const found = await foundTrips(env, cfg, tz, today);
    return json({ trips: allTrips(found, [], cfg.tripOverrides).filter((t) => (t.end || t.start) >= today) });
  }
  if (path === '/api/settings' && request.method === 'GET') {
    return json(publicConfig(await loadConfig(env)));
  }
  if (path === '/api/voice-key' && (request.method === 'GET' || request.method === 'POST')) {
    const cfg = await loadConfig(env);
    if (!cfg.voiceKey || request.method === 'POST') {
      const bytes = crypto.getRandomValues(new Uint8Array(12));
      cfg.voiceKey = 'v' + [...bytes].map((b) => b.toString(36).padStart(2, '0')).join('').slice(0, 20);
      await env.FAMDASH.put('config', JSON.stringify(cfg));
    }
    return json({ voiceKey: cfg.voiceKey, people: cfg.people.map((p) => ({ id: p.id, name: p.name })) });
  }
  const evDel = /^\/api\/events\/voice:([\w-]+)$/.exec(path);
  if (evDel && request.method === 'DELETE') {
    const list = ((await env.FAMDASH.get('local-events', 'json')) || []).filter((e) => e.id !== evDel[1]);
    await env.FAMDASH.put('local-events', JSON.stringify(list));
    return json({ ok: true });
  }
  if (path === '/api/settings' && request.method === 'POST') {
    const cfg = await loadConfig(env);
    const next = mergeSettings(cfg, await readBody(request));
    await env.FAMDASH.put('config', JSON.stringify(next));
    // drop cached calendars so new addresses show right away
    memo.clear();
    return json(publicConfig(next));
  }
  return json({ error: 'Not found' }, 404);
}

// How much larger than one CSS pixel per panel pixel the e-ink frame draws everything.
const FRAME_ZOOM = 1.25;

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === '/app.css') return new Response(appCss, { headers: { 'content-type': 'text/css; charset=utf-8', 'cache-control': 'no-cache' } });
    if (path === '/app.js') return new Response(appJs, { headers: { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-cache' } });
    if (path === '/icon.svg') return new Response(iconSvg, { headers: { 'content-type': 'image/svg+xml', 'cache-control': 'max-age=86400' } });
    if (ICON_PNGS[path]) return new Response(ICON_PNGS[path], { headers: { 'content-type': 'image/png', 'cache-control': 'max-age=86400' } });
    if (path === '/manifest.json') {
      return json({
        name: 'famdash', short_name: 'famdash', start_url: '/', display: 'standalone',
        background_color: '#e3eeee', theme_color: '#e3eeee',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' },
        ],
      });
    }

    if (path.startsWith('/api/voice/')) {
      const cfg = await loadConfig(env);
      const vk = request.headers.get('x-famdash-voice') || url.searchParams.get('vk') || '';
      if (!voiceKeyOk(cfg, vk) && !keyOk(env, getKey(request, url))) {
        return new Response('famdash needs its voice key.', { status: 401, headers: { 'content-type': 'text/plain' } });
      }
      try { return await handleVoice(request, env, url); } catch (err) {
        return new Response(String(err.message || err), { status: 400, headers: { 'content-type': 'text/plain' } });
      }
    }

    const key = getKey(request, url);
    if (!keyOk(env, key)) {
      if (path.startsWith('/api/') || path.startsWith('/frame')) return json({ error: 'Family key needed' }, 401);
      return new Response(LOCKED, { status: 401, headers: { 'content-type': 'text/html; charset=utf-8' } });
    }

    // A ?key= link stores the key on this device, then drops it from the address bar.
    if (url.searchParams.has('key') && (path === '/' || path === '/settings' || path === '/chores' || path === '/voice')) {
      url.searchParams.delete('key');
      return new Response(null, {
        status: 302,
        headers: {
          location: url.pathname + (url.search || ''),
          'set-cookie': `famdash_key=${encodeURIComponent(key)}; Path=/; Max-Age=31536000; Secure; HttpOnly; SameSite=Lax`,
        },
      });
    }

    try {
      if (path.startsWith('/api/')) return await api(request, env, url);
      if (path === '/icon-preview') return new Response(iconPreview, { headers: { 'content-type': 'text/html; charset=utf-8' } });
      if (path === '/frame-preview') {
        // The colour e-ink picture (/?still=1) at the frame's own size, scaled down to fit this window.
        const portrait = url.searchParams.get('orient') === 'portrait';
        const fw = portrait ? 1200 : 1600, fh = portrait ? 1600 : 1200;
        const pid = (url.searchParams.get('p') || '').replace(/[^\w-]/g, '').slice(0, 40);
        const src = '/?still=1' + (pid ? '&p=' + pid : '') + (url.searchParams.get('photos') === '1' ? '&photos=1' : '') + (url.searchParams.get('stress') === '1' ? '&stress=1' : '') + (url.searchParams.get('demo') === '1' ? '&demo=1' : '') + (/^\d+$/.test(url.searchParams.get('seed') || '') ? '&seed=' + url.searchParams.get('seed') : '') + (/^(photo|full)$/.test(url.searchParams.get('view') || '') ? '&view=' + url.searchParams.get('view') : '');
        // native=1 leaves it at full size (for a full-page capture at the panel's own pixels).
        // y=N shifts it up N pixels, so a short window can capture the lower part.
        const native = url.searchParams.get('native') === '1';
        const shift = Math.max(0, Math.min(fh, parseInt(url.searchParams.get('y') || '0', 10) || 0));
        // The page is laid out at the frame's size divided by FRAME_ZOOM and drawn FRAME_ZOOM times
        // larger, so text on the 10" panel (200 pixels per inch) is big enough to read across a room.
        // Whatever renders the frame's image later has to use the same zoom (as a device scale factor).
        const z = FRAME_ZOOM, lw = Math.round(fw / z), lh = Math.round(fh / z);
        const page = `<!doctype html><meta name="viewport" content="width=device-width"><title>famdash frame preview</title>
<style>html,body{margin:0;height:100%;overflow:hidden;background:#222}#f{border:0;width:${lw}px;height:${lh}px;transform-origin:0 0;display:block;transform:scale(${z})${native ? `;margin-top:-${shift}px` : ''}}</style>
<iframe id="f" src="${src}"></iframe>
${native ? '' : `<script>function fit(){var s=Math.min(innerWidth/${fw},innerHeight/${fh});document.getElementById('f').style.transform='scale('+(s*${z})+')'}fit();addEventListener('resize',fit)</script>`}`;
        return new Response(page, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
      }
      if (path === '/frame') return await renderFrame(env, url, dashboardData, () => albumList(env));
      if (path === '/frame.png') return await renderFramePng(env, url, key, ctx);
      if (path === '/' || path === '/settings' || path === '/chores' || path === '/voice') {
        return new Response(APP_HTML, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
      }
      return new Response('Not found', { status: 404 });
    } catch (err) {
      return json({ error: String(err.message || err) }, 400);
    }
  },
};
