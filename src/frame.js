// The e-ink picture: a plain server-rendered page sized for the reTerminal E1004
// (13.3", 1600x1200, E Ink Spectra 6: black, white, red, yellow, blue, green).
// /frame       -> the HTML page (also fine for a TV or anything that just shows a page)
// /frame.png   -> a PNG of that page, made with Cloudflare Browser Rendering
import { weatherSvg } from './icons.js';
import { framesOf } from './config.js';
import { addDays, dow } from './dates.js';

const INK = { black: '#000000', white: '#ffffff', red: '#e00000', yellow: '#ffd400', blue: '#0050ff', green: '#00a040', orange: '#e00000', purple: '#0050ff' };
const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const LONGDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function timeLabel(iso, tz) {
  return new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(new Date(iso)).replace(':00', '').replace(' ', '').toLowerCase();
}

export function peopleForEvent(ev, calendars, people) {
  const cal = calendars.find((c) => c.id === ev.calendarId);
  const ids = cal ? cal.people : ['all'];
  return ids.includes('all') ? [] : people.filter((p) => ids.includes(p.id));
}

export function filterForPerson(data, personId) {
  if (personId === 'everyone' || personId === 'all') return data;
  if (!personId || personId === 'family') {
    const shared = data.calendars.filter((c) => c.people.includes('all')).map((c) => c.id);
    return { ...data, events: data.events.filter((e) => shared.includes(e.calendarId)) };
  }
  const cals = data.calendars.filter((c) => c.people.includes('all') || c.people.includes(personId)).map((c) => c.id);
  const chores = data.chores.filter((c) => c.people.includes(personId));
  return { ...data, events: data.events.filter((e) => cals.includes(e.calendarId)), chores };
}

function dots(evPeople, size = 14) {
  if (!evPeople.length) return `<i class="dot" style="background:#000;width:${size}px;height:${size}px"></i>`;
  return evPeople.map((p) => `<i class="dot" style="background:${INK[p.color] || '#000'};width:${size}px;height:${size}px"></i>`).join('');
}

function avatar(p, size, key) {
  const bg = INK[p.color] || '#000';
  const fg = p.color === 'yellow' ? '#000' : '#fff';
  if (p.photo) return `<img class="av" src="/api/photo/${esc(p.id)}?key=${encodeURIComponent(key)}" width="${size}" height="${size}" style="border-color:${bg}">`;
  return `<span class="av" style="width:${size}px;height:${size}px;background:${bg};color:${fg};font-size:${Math.round(size * 0.5)}px">${esc(p.avatar || p.name.slice(0, 1))}</span>`;
}

export function frameHtml(data, { person = '', portrait = false, key = '' } = {}) {
  const tz = data.tz;
  const d = filterForPerson(data, person);
  const who = data.people.find((p) => p.id === person);
  const W = portrait ? 1200 : 1600, H = portrait ? 1600 : 1200;
  const days = portrait ? d.dates.slice(0, 5) : d.dates.slice(0, 7);
  const wx = Object.fromEntries((d.weather.days || []).map((w) => [w.date, w]));
  const today = d.today;
  const dt = new Date(`${today}T12:00:00Z`);
  const updated = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(new Date());
  const doneToday = d.done?.[today] || {};
  const choreIds = d.choreDays?.[today] || [];
  const keyFor = (c, pid) => (c.people.length > 1 ? `${c.id}:${pid}` : c.id);
  const fillOf = (color) => INK[color] || '#000';
  const textOn = (color) => (color === 'yellow' ? '#000' : '#fff');

  const peopleCards = data.people.map((p) => {
    const list = data.chores.filter((c) => choreIds.includes(c.id) && c.people.includes(p.id));
    const n = list.filter((c) => doneToday[keyFor(c, p.id)]).length;
    const pct = list.length ? Math.round((n / list.length) * 100) : 0;
    const sk = (data.streaks || {})[p.id] || { base: 0 };
    const streak = sk.base + (list.length && n === list.length ? 1 : 0);
    const lit = (list.length && n === list.length) || (!list.length && sk.base > 0);
    const flame = `<svg class="fl" viewBox="0 0 32 36" width="18" height="20"><path d="M18.5 2.5C22.8 7.6 28 13.4 28 21.6 28 28.7 22.7 33.5 16 33.5S4 28.7 4 21.9c0-4.6 2-8.2 4.8-10.6.3 3 1.4 4.9 3.3 5.7-.2-5.6 2.1-10.6 6.4-14.5Z" fill="${lit ? INK.red : '#fff'}" stroke="#000" stroke-width="2.5" stroke-linejoin="round"/><path d="M16 17.6c2.7 3 5 5.4 5 8.8 0 2.9-2.2 5-5 5s-5-2.1-5-5c0-3.4 2.3-5.8 5-8.8Z" fill="${lit ? INK.yellow : '#fff'}" stroke="#000" stroke-width="1.5"/></svg>`;
    return `<div class="pcard${person === p.id ? ' on' : ''}">${avatar(p, 46, key)}<div class="pcw"><div class="pcl"><b>${esc(p.name)}</b><span class="stk">${streak ? flame + streak : ''}</span><span>${list.length ? `${n}/${list.length}` : ''}</span></div>
      <div class="pbar"><i style="width:${pct}%;background:${fillOf(p.color)}"></i></div></div></div>`;
  }).join('');

  const dayBlock = (date) => {
    const evs = d.events.filter((e) => e.startDate <= date && e.endDate >= date)
      .sort((a, b) => (a.allDay === b.allDay ? (a.start < b.start ? -1 : 1) : a.allDay ? -1 : 1));
    const w = wx[date];
    const meal = d.meals.byDate?.[date];
    const max = portrait ? 6 : 7;
    const items = evs.slice(0, max).map((e) => {
      const ps = peopleForEvent(e, d.calendars, d.people);
      const color = ps.length === 1 ? ps[0].color : null;
      const style = color ? `background:${fillOf(color)};color:${textOn(color)};border-color:${fillOf(color)}` : '';
      const marks = ps.length > 1 ? ps.map((p) => `<i class="dot" style="background:${fillOf(p.color)};color:${textOn(p.color)}">${esc(p.name.slice(0, 1))}</i>`).join('') : '';
      return `<li class="ev${e.allDay ? ' allday' : ''}" style="${style}"><span class="t">${esc(e.title)}</span>${e.allDay ? '' : `<span class="tm">${esc(timeLabel(e.start, tz))} – ${esc(timeLabel(e.end, tz))}</span>`}${marks ? `<span class="dots">${marks}</span>` : ''}</li>`;
    }).join('');
    const more = evs.length > max ? `<li class="more">+${evs.length - max} more</li>` : '';
    const n = Number(date.slice(8));
    return `<section class="day${date === today ? ' today' : ''}"><div class="dl">
      <header><span class="dn">${DAY[dow(date)]}</span><span class="num${date === today ? ' tnum' : ''}">${n}</span>
      ${w ? `<span class="wx">${weatherSvg(w.icon, 34)}<b>${w.high ?? '–'}°</b><small>${w.low ?? '–'}°</small></span>` : ''}</header>
      <div class="meal${meal ? '' : ' nomeal'}"><span>${meal ? esc(meal.title) : 'No dinner planned'}</span></div></div>
      <ul>${items || '<li class="none">Nothing planned</li>'}${more}</ul>
    </section>`;
  };

  const peopleShown = who ? [who] : d.people;
  const ico = (name, color) => (data.icons && data.icons[name] ? `<svg class="ci" viewBox="0 0 256 256" width="24" height="24"><path d="${data.icons[name]}" fill="${color}"/></svg>` : '');
  const choreCols = peopleShown.map((p) => {
    const list = d.chores.filter((c) => choreIds.includes(c.id) && c.people.includes(p.id));
    return `<div class="cc"><div class="ccn" style="color:${p.color === 'yellow' ? '#000' : fillOf(p.color)}">${esc(p.name)}</div><ul>${
      list.map((c) => {
        const isDone = doneToday[keyFor(c, p.id)];
        return `<li class="${isDone ? 'done' : ''}"><i class="box" style="border-color:${fillOf(p.color)};${isDone ? `background:${fillOf(p.color)}` : ''}">${isDone ? '✓' : ''}</i>${ico(c.iconName, p.color === 'yellow' ? '#000' : fillOf(p.color))}${esc(c.title)}</li>`;
      }).join('') || '<li class="none">No chores today</li>'
    }</ul></div>`;
  }).join('') + (who ? (() => {
    const sk = (data.streaks || {})[who.id] || {};
    const jobs = (data.bonus || []).filter((c) => !c.people.length || c.people.includes(who.id));
    return `<div class="cc"><div class="ccn">Bonus jobs${sk.shields ? ` · ${sk.shields} shield${sk.shields === 1 ? '' : 's'}` : ''}</div><ul>${
      jobs.slice(0, 5).map((c) => `<li>${ico(c.iconName === 'sparkle' ? 'sparkle' : c.iconName, '#0050ff')}${esc(c.title)}</li>`).join('') || '<li class="none">No bonus jobs right now</li>'
    }</ul></div>`;
  })() : '');

  const viewLabel = who ? `${esc(who.name)}'s week` : person === 'everyone' || person === 'all' ? 'Everyone' : 'Family calendar';

  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=${W}">
<title>famdash frame</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500;9..144,600&family=Nunito:wght@600;700;800;900&display=block">
<style>
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:${W}px;height:${H}px;background:#fff;color:#000;font-family:"Nunito",Arial,sans-serif;overflow:hidden}
.wrap{display:flex;flex-direction:column;height:100%;padding:30px 34px 22px;gap:18px}
.top{display:flex;align-items:center;gap:24px}
.top h1{font-family:"Fraunces",Georgia,serif;font-weight:600;font-size:52px;letter-spacing:-.5px;line-height:1}
.top .date{font-family:"Fraunces",Georgia,serif;font-size:30px;font-weight:500;margin-top:6px}
.trip{margin-left:auto;border:3px solid #000;border-radius:20px;padding:8px 18px;font-size:24px;line-height:1.15}
.trip small{display:block;font-size:17px;font-weight:800}
.trip.pack{background:#ffd400}
.trip+.now{margin-left:0}
.view{display:inline-block;margin-left:12px;font-family:"Nunito";font-size:18px;font-weight:800;border:3px solid #000;border-radius:999px;padding:2px 14px;vertical-align:4px}
.now{margin-left:auto;display:flex;align-items:center;gap:10px}
.now b{font-size:54px;font-weight:900;line-height:1}
.now small{display:block;font-size:18px;font-weight:700}
.people{display:grid;grid-template-columns:repeat(${data.people.length},1fr);gap:14px}
.pcard{display:flex;align-items:center;gap:12px;border:3px solid #000;border-radius:999px;padding:6px 18px 6px 6px}
.pcard.on{background:#000;color:#fff}
.pcw{flex:1}
.pcl{display:flex;justify-content:space-between;font-size:21px}
.pcl span{font-weight:800}
.stk{display:inline-flex;align-items:center;gap:2px;margin-left:auto;margin-right:8px;font-weight:900}
.pbar{height:10px;border:2.5px solid currentColor;border-radius:99px;margin-top:5px;overflow:hidden}
.pbar i{display:block;height:100%}
.av{flex:none;display:inline-grid;place-items:center;border-radius:50%;font-weight:900;border:3px solid #000;object-fit:cover}
.grid{flex:1;display:grid;grid-template-${portrait ? 'rows' : 'columns'}:repeat(${days.length},minmax(0,1fr));gap:12px;min-height:0}
.day{border:3px solid #000;border-radius:24px;padding:12px 12px 10px;display:flex;flex-direction:column;gap:8px;overflow:hidden;min-${portrait ? 'height' : 'width'}:0}
.day header{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.dl{display:${portrait ? 'flex;flex-direction:column;gap:8px' : 'contents'}}
${portrait ? '.day{display:grid;grid-template-columns:270px minmax(0,1fr);gap:16px;align-items:start}.day ul{display:grid;grid-template-columns:1fr 1fr;gap:8px}.day ul .ev{width:auto}' : ''}
.dn{font-family:"Fraunces",Georgia,serif;font-size:28px;font-weight:600}
.num{font-family:"Fraunces",Georgia,serif;font-size:28px;font-weight:500}
.tnum{background:#e00000;color:#fff;font-family:"Nunito";font-weight:900;font-size:22px;width:38px;height:38px;border-radius:50%;display:inline-grid;place-items:center}
.wx{${portrait ? 'width:100%;' : 'width:100%;'}display:flex;align-items:center;gap:2px;font-size:19px}
.wx small{font-size:17px;margin-left:3px}
.meal{background:#ffd400;border-radius:16px;padding:6px 12px;font-size:${portrait ? 21 : 17}px;font-weight:900;line-height:1.2}
.meal span{overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
.meal.nomeal{background:#fff;border:2.5px solid #000;font-weight:700;font-style:italic}
.day ul{list-style:none;display:flex;flex-direction:${portrait ? 'row' : 'column'};flex-wrap:wrap;gap:7px;flex:1;align-content:flex-start}
.ev{position:relative;border:3px solid #000;border-radius:14px;padding:6px 10px;font-size:${portrait ? 21 : 18}px;line-height:1.2;${portrait ? 'width:calc(50% - 4px);' : ''}}
.ev .t{font-weight:900;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.ev .tm{display:block;font-size:${portrait ? 18 : 15}px;font-weight:700}
.ev.allday{border-radius:999px}
.dots{display:flex;gap:3px;margin-top:4px}
.dot{width:22px;height:22px;border-radius:50%;border:2px solid #000;display:inline-grid;place-items:center;font-size:12px;font-weight:900;font-style:normal}
.none{font-size:18px;font-style:italic;font-weight:600}
.more{font-size:17px;font-weight:900}
.ci{flex:none}
.chores{display:grid;grid-template-columns:repeat(${peopleShown.length + (who ? 1 : 0)},1fr);gap:16px;border-top:3px solid #000;padding-top:14px}
.ccn{font-family:"Fraunces",Georgia,serif;font-size:24px;font-weight:600;margin-bottom:4px}
.cc ul{list-style:none}
.cc li{display:flex;align-items:center;gap:8px;font-size:19px;font-weight:700;margin-bottom:5px}
.cc li.done{text-decoration:line-through}
.box{flex:none;width:24px;height:24px;border:3px solid #000;border-radius:7px;display:inline-grid;place-items:center;font-style:normal;font-size:15px;font-weight:900;color:#fff}
.foot{display:flex;justify-content:space-between;font-size:15px;font-weight:700}
</style></head><body><div class="wrap">
<div class="top"><div><h1>${esc(data.familyName || 'Our Family')}<span class="view">${viewLabel}</span></h1>
<div class="date">${LONGDAY[dt.getUTCDay()]}, ${MONTH[dt.getUTCMonth()]} ${dt.getUTCDate()}</div></div>
${data.trip ? `<div class="trip${data.trip.phase === 'pack' ? ' pack' : ''}"><b>${esc(data.trip.phase === 'during' ? (data.trip.days === 0 ? `${data.trip.name} starts today` : `Enjoy ${data.trip.name}!`) : `${data.trip.name} ${data.trip.days === 1 ? 'tomorrow' : `in ${data.trip.days} days`}`)}</b>${data.trip.phase === 'pack' ? `<small>${data.trip.days === 7 ? '1 week' : `${data.trip.days} day${data.trip.days === 1 ? '' : 's'}`} to go: start laundry and packing</small>` : ''}</div>` : ''}
${d.weather.now ? `<div class="now">${weatherSvg(d.weather.now.icon, 84)}<div><b>${d.weather.now.temp}°</b><small>${esc(d.weather.now.text)}</small></div></div>` : ''}</div>
<div class="people">${peopleCards}</div>
<div class="grid">${days.map(dayBlock).join('')}</div>
<div class="chores">${choreCols}</div>
<div class="foot"><span>famdash</span><span>Updated ${esc(updated)}</span></div>
</div></body></html>`;
}

// Photo mode for the e-ink frame: a full photo with a white band of today and tomorrow.
export function photoFrameHtml(data, photo, { portrait = false } = {}) {
  const tz = data.tz;
  const d = filterForPerson(data, 'family');
  const W = portrait ? 1200 : 1600, H = portrait ? 1600 : 1200;
  const wx = Object.fromEntries((data.weather.days || []).map((w) => [w.date, w]));
  const fillOf = (color) => INK[color] || '#000';
  const dt = new Date(`${data.today}T12:00:00Z`);
  const t = data.trip;
  const tripTxt = t ? (t.phase === 'during' ? (t.days === 0 ? `${t.name} starts today` : `Enjoy ${t.name}!`) : `${t.name} ${t.days === 1 ? 'tomorrow' : `in ${t.days} days`}`) : '';
  const day = (date, label) => {
    const w = wx[date];
    const evs = d.events.filter((e) => e.startDate <= date && e.endDate >= date)
      .sort((a, b) => (a.allDay === b.allDay ? (a.start < b.start ? -1 : 1) : a.allDay ? -1 : 1));
    const meal = data.meals?.byDate?.[date];
    return `<div class="pd"><div class="pdh"><b>${label}</b>${w ? `<span>${weatherSvg(w.icon, 40)}<b>${w.high ?? '–'}°</b> ${w.low ?? '–'}°</span>` : ''}</div>
      <ul>${evs.slice(0, 3).map((e) => {
        const ps = peopleForEvent(e, data.calendars, data.people);
        const c = ps.length === 1 ? fillOf(ps[0].color) : '#000';
        return `<li><i style="background:${c}"></i>${e.allDay ? '' : `<em>${esc(timeLabel(e.start, tz))}</em>`}${esc(e.title)}</li>`;
      }).join('') || '<li class="none">Nothing planned</li>'}${evs.length > 3 ? `<li class="none">+${evs.length - 3} more</li>` : ''}</ul>
      ${meal ? `<div class="pm">Dinner: ${esc(meal.title)}</div>` : ''}</div>`;
  };
  return `<!doctype html><html><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500;9..144,600&family=Nunito:wght@600;700;800;900&display=swap" rel="stylesheet">
<style>
*{box-sizing:border-box}html,body{margin:0;width:${W}px;height:${H}px;overflow:hidden;background:#fff;color:#000;font-family:"Nunito",sans-serif}
.ph{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:50% 28%}
.band{position:absolute;left:24px;right:24px;bottom:24px;background:#fff;border:3px solid #000;border-radius:28px;padding:20px 26px}
.bt{display:flex;align-items:center;gap:18px;margin-bottom:12px}
.bt h1{margin:0;font-family:"Fraunces",serif;font-weight:600;font-size:40px}
.bt .now{display:flex;align-items:center;gap:6px;font-size:26px;font-weight:800}
.trip{margin-left:auto;border:3px solid #000;border-radius:999px;padding:4px 16px;font-size:22px;font-weight:900}
.trip.pack{background:#ffd400}
.days{display:grid;grid-template-columns:1fr 1fr;gap:22px}
.pdh{display:flex;align-items:center;justify-content:space-between;font-size:26px;border-bottom:3px solid #000;padding-bottom:6px;margin-bottom:6px}
.pdh span{display:flex;align-items:center;gap:6px;font-size:22px}
ul{list-style:none;margin:0;padding:0}
li{display:flex;align-items:center;gap:8px;font-size:22px;font-weight:800;margin:5px 0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
li i{flex:none;width:14px;height:14px;border-radius:50%;border:2px solid #000}
li em{font-style:normal;font-weight:700}
li.none{font-weight:700}
.pm{font-size:19px;font-weight:700;margin-top:6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
</style></head><body>
${photo ? `<img class="ph" src="${esc(photo)}" alt="">` : ''}
<div class="band"><div class="bt"><h1>${LONGDAY[dt.getUTCDay()]}, ${MONTH[dt.getUTCMonth()]} ${dt.getUTCDate()}</h1>
${data.weather.now ? `<span class="now">${weatherSvg(data.weather.now.icon, 44)}${data.weather.now.temp}°</span>` : ''}
${t ? `<span class="trip${t.phase === 'pack' ? ' pack' : ''}">${esc(tripTxt)}${t.phase === 'pack' ? ' · time to pack' : ''}</span>` : ''}</div>
<div class="days">${day(data.today, 'Today')}${day(data.dates[1], 'Tomorrow')}</div></div>
</body></html>`;
}

async function frameChoice(env, url) {
  const cfg = (await env.FAMDASH.get('config', 'json')) || {};
  const frames = framesOf(cfg);
  const fid = (url.searchParams.get('f') || '').toLowerCase();
  const f = frames.find((x) => x.id === fid) || frames[0];
  const o = url.searchParams.get('orient');
  const portrait = o ? o === 'portrait' : (f.orient || 'portrait') === 'portrait';
  const pm = url.searchParams.get('photo');
  const photo = pm ? pm === '1' : f.mode === 'photo' && Boolean(cfg.photos && cfg.photos.album);
  const pp = url.searchParams.get('p');
  const person = (pp != null ? pp : f.view === 'family' ? '' : f.view || '').replace(/[^\w-]/g, '');
  return { portrait, photo, person, frameId: f.id };
}

export async function renderFrame(env, url, dashboardData, albumPhotos) {
  const data = await dashboardData(env, { days: 7 });
  const choice = await frameChoice(env, url);
  if (choice.photo) {
    const portrait = choice.portrait;
    const list = albumPhotos ? await albumPhotos().catch(() => []) : [];
    const every = Math.min(3600, Math.max(60, Number(url.searchParams.get('maxAge')) || 600));
    const pick = list.length ? list[Math.floor(Date.now() / (every * 1000)) % list.length] : null;
    // Uncropped, so the page can keep the subject above the white band.
    const photo = pick ? `${pick.u}=w${portrait ? 1600 : 2000}-h${portrait ? 1600 : 2000}` : '';
    return new Response(photoFrameHtml(data, photo, { portrait }), { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
  }
  const html = frameHtml(data, {
    person: choice.person,
    portrait: choice.portrait,
    key: url.searchParams.get('key') || '',
  });
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
}

export async function renderFramePng(env, url, key, ctx) {
  if (!env.BROWSER) return new Response('Picture rendering is not set up (no BROWSER binding).', { status: 501 });
  const { portrait, photo: photoMode, person, frameId } = await frameChoice(env, url);
  const cacheKey = `framepng:${frameId}:${photoMode ? 'photo' : person || 'family'}:${portrait ? 'p' : 'l'}`;
  const maxAge = Math.min(3600, Math.max(60, Number(url.searchParams.get('maxAge')) || 600));
  const { value, metadata } = await env.FAMDASH.getWithMetadata(cacheKey, 'arrayBuffer');
  if (value && metadata && Date.now() - metadata.at < maxAge * 1000) {
    return new Response(value, { headers: { 'content-type': 'image/png', 'cache-control': 'no-store', 'x-famdash-cached': '1' } });
  }
  const { default: puppeteer } = await import('@cloudflare/puppeteer');
  const browser = await puppeteer.launch(env.BROWSER);
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: portrait ? 1200 : 1600, height: portrait ? 1600 : 1200, deviceScaleFactor: 1 });
    const target = new URL('/frame', url.origin);
    target.searchParams.set('f', frameId);
    target.searchParams.set('p', person);
    target.searchParams.set('orient', portrait ? 'portrait' : 'landscape');
    target.searchParams.set('photo', photoMode ? '1' : '0');
    if (photoMode) { target.searchParams.set('maxAge', String(maxAge)); }
    target.searchParams.set('key', key);
    await page.goto(target.toString(), { waitUntil: 'networkidle0', timeout: 25000 });
    await page.evaluate(() => document.fonts.ready);
    const png = await page.screenshot({ type: 'png' });
    ctx.waitUntil(env.FAMDASH.put(cacheKey, png, { metadata: { at: Date.now() }, expirationTtl: 86400 }));
    return new Response(png, { headers: { 'content-type': 'image/png', 'cache-control': 'no-store' } });
  } finally {
    await browser.close();
  }
}
