// Voice: small endpoints that Siri Shortcuts call. They use a separate "voice key" that can
// only read and add chores and add events, so a Shortcut never carries the family key.
import { todayIn, addDays, dow } from './dates.js';
import { occursOn, cleanChore, doneEntry, doneKey, isShared } from './chores.js';
import { loadConfig } from './config.js';

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const text = (s, status = 200) => new Response(s, { status, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });

export function voiceKeyOk(cfg, key) {
  return Boolean(cfg.voiceKey && key && key.length === cfg.voiceKey.length && key === cfg.voiceKey);
}

export function listWords(items) {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

function findPerson(cfg, name) {
  const n = String(name || '').trim().toLowerCase();
  return cfg.people.find((p) => p.id === n || p.name.toLowerCase() === n || p.name.toLowerCase().startsWith(n));
}

// "today", "tomorrow", "saturday", "every saturday", "every week" -> chore timing
export function parseWhen(raw, today) {
  const w = String(raw || 'today').toLowerCase().trim();
  if (!w || w === 'today' || w === 'tonight') return { freq: 'once', date: today };
  if (w === 'tomorrow') return { freq: 'once', date: addDays(today, 1) };
  const day = DAYS.findIndex((d) => w.includes(d));
  if (/every|each|weekly/.test(w)) {
    if (/other/.test(w)) return { freq: 'biweekly', days: [day >= 0 ? day : dow(today)], start: today };
    if (/day\b/.test(w) && day < 0) return { freq: 'weekly', days: [0, 1, 2, 3, 4, 5, 6] };
    return { freq: 'weekly', days: [day >= 0 ? day : dow(today)] };
  }
  if (day >= 0) {
    const ahead = (day - dow(today) + 7) % 7;
    return { freq: 'once', date: addDays(today, ahead) };
  }
  return { freq: 'once', date: today };
}

// "feed the dog tomorrow" -> { title: "feed the dog", when: "tomorrow" }
export function splitTitle(raw) {
  const t = String(raw || '').trim().replace(/[.!?]+$/, '');
  const m = /^(.*?)\s+((?:every\s+(?:other\s+)?|each\s+|on\s+)?(?:today|tonight|tomorrow|day|week|sunday|monday|tuesday|wednesday|thursday|friday|saturday))$/i.exec(t);
  return m ? { title: m[1], when: m[2].replace(/^on\s+/i, '') } : { title: t, when: '' };
}


export async function handleVoice(request, env, url) {
  const cfg = await loadConfig(env);
  const tz = env.TZ || 'America/Los_Angeles';
  const today = todayIn(tz);
  let body = {};
  if (request.method === 'POST') {
    const raw = await request.text();
    try { body = JSON.parse(raw); } catch { body = Object.fromEntries(new URLSearchParams(raw)); }
  }
  const get = (k) => body[k] ?? url.searchParams.get(k) ?? '';
  const person = findPerson(cfg, get('person'));
  const path = url.pathname;
  if (path === '/api/voice/show') return showView(env, cfg, person, String(get('view')));
  if (path === '/api/voice/done' && request.method === 'POST') return checkOff(env, cfg, person, String(get('title')), today);
  if (!person) return text("I couldn't tell who that's for.", 400);

  if (path === '/api/voice/chores') {
    const date = /tomorrow/i.test(get('day')) ? addDays(today, 1) : today;
    const when = date === today ? 'today' : 'tomorrow';
    const chores = ((await env.FAMDASH.get('chores', 'json')) || []).filter((c) => c.people.includes(person.id) && occursOn(c, date));
    const done = (await env.FAMDASH.get(`done:${date}`, 'json')) || {};
    const left = chores.filter((c) => !doneEntry(done, c, person.id)).map((c) => c.title);
    const finished = chores.filter((c) => doneEntry(done, c, person.id)).map((c) => c.title);
    if (!chores.length) return text(`${person.name}, you have no chores ${when}.`);
    if (!left.length) return text(chores.length === 1 ? `Nice work ${person.name}! Your chore is done ${when}.` : `Nice work ${person.name}! All ${chores.length} of your chores are done ${when}.`);
    let s = `${person.name}, you have ${left.length} ${left.length === 1 ? 'chore' : 'chores'} left ${when}: ${listWords(left)}.`;
    if (finished.length) s += ` You already did ${listWords(finished)}.`;
    return text(s);
  }

  if (path === '/api/voice/add-chore' && request.method === 'POST') {
    let title = String(get('title')).trim();
    let when = String(get('when')).trim();
    if (!when) ({ title, when } = splitTitle(title));
    if (!title) return text('What is the chore called?', 400);
    const timing = parseWhen(when, today);
    const list = (await env.FAMDASH.get('chores', 'json')) || [];
    const chore = cleanChore({ title: title.charAt(0).toUpperCase() + title.slice(1), people: [person.id], start: today, ...timing, by: 'voice' });
    // drop one-time chores that are more than two weeks old
    const kept = list.filter((c) => c.freq !== 'once' || c.date >= addDays(today, -14));
    kept.push(chore);
    await env.FAMDASH.put('chores', JSON.stringify(kept));
    const whenSaid = timing.freq === 'once'
      ? (timing.date === today ? 'for today' : timing.date === addDays(today, 1) ? 'for tomorrow' : `for ${DAYS[dow(timing.date)]}`)
      : timing.freq === 'biweekly' ? `every other ${DAYS[timing.days[0]]}` : timing.days.length === 7 ? 'every day' : `every ${DAYS[timing.days[0]]}`;
    return text(`Added "${chore.title}" to ${person.name}'s chores ${whenSaid}.`);
  }

  if (path === '/api/voice/add-event' && request.method === 'POST') {
    const title = String(get('title')).trim();
    const startRaw = String(get('start')).trim();
    if (!title) return text('What is the event called?', 400);
    const start = new Date(startRaw);
    if (!startRaw || Number.isNaN(start.getTime())) return text("I didn't catch when that is.", 400);
    const minutes = Math.min(24 * 60, Math.max(15, Number(get('minutes')) || 60));
    const allDay = /^\d{4}-\d{2}-\d{2}$/.test(startRaw);
    const ev = {
      id: 'v' + Date.now().toString(36),
      person: get('forEveryone') && /yes|true|1/i.test(get('forEveryone')) ? 'all' : person.id,
      title: title.charAt(0).toUpperCase() + title.slice(1),
      allDay,
      start: allDay ? startRaw : start.toISOString(),
      end: allDay ? startRaw : new Date(start.getTime() + minutes * 60000).toISOString(),
      by: person.id,
    };
    const list = ((await env.FAMDASH.get('local-events', 'json')) || []).filter((e) => (e.end || e.start).slice(0, 10) >= addDays(today, -30));
    list.push(ev);
    await env.FAMDASH.put('local-events', JSON.stringify(list));
    const whenSaid = allDay
      ? new Date(`${startRaw}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' })
      : start.toLocaleString('en-US', { timeZone: tz, weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    return text(`Added "${ev.title}" on ${whenSaid}.`);
  }

  return text('Not found', 404);
}

// Voice-added events in the same shape as calendar events.
export async function localEvents(env, cfg, tz, fromDate, toDate) {
  const list = (await env.FAMDASH.get('local-events', 'json')) || [];
  return list.map((e) => {
    const startDate = e.allDay ? e.start : todayIn(tz, new Date(e.start));
    const endDate = e.allDay ? e.end : todayIn(tz, new Date(Math.max(new Date(e.start).getTime(), new Date(e.end).getTime() - 1)));
    return {
      id: `voice:${e.id}`, calendarId: e.person === 'all' ? 'voice-all' : `voice-${e.person}`,
      title: e.title, location: '', description: `Added by voice${cfg.people.find((p) => p.id === e.by) ? ` by ${cfg.people.find((p) => p.id === e.by).name}` : ''}.`,
      allDay: e.allDay, start: e.allDay ? new Date(`${e.start}T08:00:00Z`).toISOString() : e.start, end: e.allDay ? new Date(`${e.end}T08:00:00Z`).toISOString() : e.end,
      startDate, endDate, voice: true,
    };
  }).filter((e) => e.endDate >= fromDate && e.startDate < toDate);
}

export function voiceCalendars(cfg) {
  return [{ id: 'voice-all', name: 'Added by voice', people: ['all'] }]
    .concat(cfg.people.map((p) => ({ id: `voice-${p.id}`, name: 'Added by voice', people: [p.id] })));
}

// "Show the full dashboard" / "show the family dashboard" / "show my dashboard" / "show the photo".
// What the frame shows is kept in KV; a person's view goes back to the family after 30 minutes.
export const PERSON_MINUTES = 30;
export function parseView(cfg, person, said) {
  const w = String(said || '').toLowerCase();
  const named = cfg.people.find((p) => new RegExp(`\\b${p.name.toLowerCase()}`).test(w));
  if (named) return { view: 'person', person: named.id };
  if (/\b(my|me|mine|personal)\b/.test(w)) return person ? { view: 'person', person: person.id } : { error: "I couldn't tell whose dashboard to show." };
  if (/photo|picture|normal|default|regular|back/.test(w)) return { view: 'photo' };
  if (/full|family|everything|whole|calendar|big|all/.test(w) || !w.trim()) return { view: 'full' };
  return { error: 'Say full, photo, or my dashboard.' };
}

async function showView(env, cfg, person, said) {
  const v = parseView(cfg, person, said);
  if (v.error) return text(v.error, 400);
  const prev = (await env.FAMDASH.get('display', 'json')) || {};
  const next = v.view === 'person'
    ? { view: 'person', person: v.person, until: Date.now() + PERSON_MINUTES * 60000, back: prev.view === 'person' ? prev.back || 'photo' : prev.view || 'photo' }
    : { view: v.view };
  await env.FAMDASH.put('display', JSON.stringify(next));
  if (v.view === 'person') {
    const p = cfg.people.find((x) => x.id === v.person);
    return text(`Showing ${p.name}'s dashboard for the next ${PERSON_MINUTES} minutes.`);
  }
  return text(v.view === 'full' ? 'Showing the full family dashboard.' : 'Showing the photo again.');
}

// The view the frame should show now.
export function currentView(d, now = Date.now()) {
  if (!d || !d.view) return { view: 'photo' };
  if (d.view === 'person' && !(d.until > now)) return { view: d.back || 'photo' };
  return d.view === 'person' ? { view: 'person', person: d.person } : { view: d.view };
}

// Words for matching a spoken chore to a title: no little words, and plurals or -ing trimmed,
// so "dishes" finds "dishwasher" and "folding" finds "Fold laundry".
const STOP = new Set(['the', 'a', 'an', 'my', 'our', 'off', 'of', 'to', 'and', 'for', 'up', 'out', 'i', 'did', 'done', 'finished', 'check', 'mark', 'please']);
function stems(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/)
    .filter((w) => w && !STOP.has(w))
    .map((w) => w.replace(/(ing|es|s)$/, '')).filter((w) => w.length > 1);
}
export function matchChores(said, chores) {
  const want = stems(said);
  if (!want.length) return [];
  const scored = chores.map((c) => {
    const have = stems(c.title);
    const hits = want.filter((w) => have.some((h) => h.startsWith(w) || w.startsWith(h))).length;
    return { c, score: hits / Math.max(want.length, have.length) + (hits === want.length ? 0.5 : 0) };
  }).filter((x) => x.score > 0.3).sort((a, b) => b.score - a.score);
  if (!scored.length) return [];
  return scored.filter((x) => x.score >= scored[0].score - 0.3).map((x) => x.c);
}

async function checkOff(env, cfg, person, said, today) {
  // "Connor's vacuum" or "vacuum for Connor" names someone; otherwise it's whoever the shortcut is for,
  // and with nobody named, anyone's chore today.
  const named = cfg.people.find((p) => new RegExp(`\\b${p.name.toLowerCase()}('s)?\\b`).test(said.toLowerCase()));
  const who = named || person;
  const rest = named ? said.replace(new RegExp(`\\b(for\\s+)?${named.name}('s)?\\b`, 'i'), ' ') : said;
  const all = ((await env.FAMDASH.get('chores', 'json')) || []).filter((c) => c.freq !== 'bonus' && occursOn(c, today));
  const key = `done:${today}`;
  const done = (await env.FAMDASH.get(key, 'json')) || {};
  // Each (chore, person) pair still to do; a shared chore is one pair for everyone.
  const pairs = [];
  for (const c of all) {
    const ids = who ? (c.people.includes(who.id) ? [who.id] : []) : isShared(c) ? [c.people[0]] : c.people;
    for (const pid of ids) if (!doneEntry(done, c, pid)) pairs.push({ ...c, _pid: pid, _key: c.id + ':' + pid });
  }
  const found = matchChores(rest, pairs);
  const nameOf = (pid) => (cfg.people.find((p) => p.id === pid) || {}).name || pid;
  if (!found.length) {
    const already = matchChores(rest, all.filter((c) => !who || c.people.includes(who.id)));
    if (already.length) return text(`"${already[0].title}" is already checked off${who ? ` for ${who.name}` : ''}.`);
    return text(`I couldn't find "${rest.trim()}" in ${who ? `${who.name}'s` : "today's"} chores.`);
  }
  if (found.length > 1) {
    const sameChore = found.every((x) => x.id === found[0].id);
    if (sameChore) return text(`${listWords(found.map((x) => nameOf(x._pid)))} all have "${found[0].title}". Say whose, like "${nameOf(found[0]._pid)}'s ${found[0].title.toLowerCase()}".`);
    return text(`Did you mean ${listWords([...new Set(found.map((x) => `"${x.title}"`))].slice(0, 3)).replace(/ and /, ' or ')}?`);
  }
  const c = found[0];
  done[doneKey(c, c._pid)] = { by: who ? who.id : c._pid, at: new Date().toISOString(), voice: true };
  await env.FAMDASH.put(key, JSON.stringify(done), { expirationTtl: 400 * 86400 });
  const pid = c._pid;
  const left = all.filter((x) => x.people.includes(pid) && !doneEntry(done, x, pid)).length;
  const whose = isShared(c) ? ' for everyone' : who ? '' : ` for ${nameOf(pid)}`;
  return text(`Checked off "${c.title}"${whose}. ${left ? `${nameOf(pid)} has ${left} left today.` : `That was ${nameOf(pid)}'s last one today!`}`);
}
