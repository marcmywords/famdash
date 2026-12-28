// The e-ink picture: a plain server-rendered page sized for the reTerminal E1004
// (13.3", 1600x1200, E Ink Spectra 6: black, white, red, yellow, blue, green).
// /frame       -> the HTML page (also fine for a TV or anything that just shows a page)
// /frame.png   -> a PNG of that page, made with Cloudflare Browser Rendering
import { weatherSvg } from './icons.js';
import { addDays, dow } from './dates.js';

const INK = { black: '#000000', white: '#ffffff', red: '#e00000', yellow: '#ffd400', blue: '#0050ff', green: '#00a040', orange: '#e00000', purple: '#0050ff' };
const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const LONGDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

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
  const days = portrait ? d.dates.slice(0, 4) : d.dates.slice(0, 7);
  const wx = Object.fromEntries((d.weather.days || []).map((w) => [w.date, w]));
  const today = d.today;
  const dt = new Date(`${today}T12:00:00Z`);
  const updated = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(new Date());

  const dayBlock = (date) => {
    const evs = d.events.filter((e) => e.startDate <= date && e.endDate >= date)
      .sort((a, b) => (a.allDay === b.allDay ? (a.start < b.start ? -1 : 1) : a.allDay ? -1 : 1));
    const w = wx[date];
    const meal = d.meals.byDate?.[date];
    const max = portrait ? 7 : 9;
    const shown = evs.slice(0, max);
    const items = shown.map((e) => `<li>${dots(peopleForEvent(e, d.calendars, d.people))}<span class="t">${e.allDay ? '' : `<b>${esc(timeLabel(e.start, tz))}</b> `}${esc(e.title)}</span></li>`).join('');
    const more = evs.length > max ? `<li class="more">+${evs.length - max} more</li>` : '';
    const label = date === today ? 'Today' : date === addDays(today, 1) ? 'Tomorrow' : LONGDAY[dow(date)];
    return `<section class="day${date === today ? ' today' : ''}">
      <header><div><div class="dn">${label}</div><div class="dd">${DAY[dow(date)]} ${Number(date.slice(8))}</div></div>
      ${w ? `<div class="wx">${weatherSvg(w.icon, portrait ? 56 : 48)}<div><b>${w.high ?? '–'}°</b><span>${w.low ?? '–'}°</span></div></div>` : ''}</header>
      <ul>${items || '<li class="none">Nothing planned</li>'}${more}</ul>
      <footer${meal ? '' : ' class="nomeal"'}><span class="tag">Dinner</span>${meal ? esc(meal.title) : 'No dinner planned'}</footer>
    </section>`;
  };

  const choreIds = d.choreDays?.[today] || [];
  const doneToday = d.done?.[today] || {};
  const peopleShown = who ? [who] : d.people;
  const choreCols = peopleShown.map((p) => {
    const list = d.chores.filter((c) => choreIds.includes(c.id) && c.people.includes(p.id));
    return `<div class="pc">${avatar(p, 44, key)}<div><div class="pn">${esc(p.name)}</div><ul>${
      list.map((c) => {
        const isDone = doneToday[c.people.length > 1 ? `${c.id}:${p.id}` : c.id];
        return `<li class="${isDone ? 'done' : ''}"><i class="box">${isDone ? '✓' : ''}</i>${esc(c.title)}</li>`;
      }).join('') || '<li class="none">No chores today</li>'
    }</ul></div></div>`;
  }).join('');

  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=${W}">
<title>famdash frame</title>
<style>
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:${W}px;height:${H}px;background:#fff;color:#000;font-family:"Inter","Helvetica Neue",Arial,sans-serif;-webkit-font-smoothing:none;overflow:hidden}
.wrap{display:flex;flex-direction:column;height:100%;padding:28px 32px 24px}
.top{display:flex;align-items:flex-end;justify-content:space-between;border-bottom:4px solid #000;padding-bottom:14px}
.date{font-size:${portrait ? 54 : 58}px;font-weight:800;letter-spacing:-1px;line-height:1}
.sub{font-size:24px;margin-top:8px;display:flex;gap:16px;align-items:center}
.now{display:flex;align-items:center;gap:12px;font-size:56px;font-weight:800}
.now small{display:block;font-size:22px;font-weight:600}
.who{display:inline-flex;align-items:center;gap:10px;font-weight:700}
.grid{flex:1;display:grid;grid-template-${portrait ? 'rows' : 'columns'}:repeat(${days.length},1fr);gap:0;margin-top:16px;min-height:0}
.day{display:flex;flex-direction:column;padding:${portrait ? '10px 0' : '0 12px'};border-${portrait ? 'bottom' : 'right'}:2px solid #000;min-${portrait ? 'height' : 'width'}:0;overflow:hidden}
.day:last-child{border:0}
.day header{display:flex;flex-direction:${portrait ? 'row' : 'column'};justify-content:space-between;align-items:${portrait ? 'center' : 'flex-start'};gap:4px;margin-bottom:10px}
.dn{font-size:${portrait ? 30 : 26}px;font-weight:800}
.dd{font-size:20px}
.today .dn{background:#000;color:#fff;padding:2px 10px;border-radius:8px;display:inline-block}
.wx{display:flex;align-items:center;gap:6px;font-size:22px}
.wx b{font-size:24px}.wx span{font-size:20px;margin-left:6px}
.day ul{list-style:none;flex:1;${portrait ? 'columns:2;column-gap:24px;' : ''}}
.day li{display:flex;gap:8px;align-items:flex-start;font-size:${portrait ? 24 : 21}px;line-height:1.2;margin-bottom:9px;break-inside:avoid}
.day li .t{overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
.dot{flex:none;display:inline-block;border:2px solid #000;border-radius:50%;margin-top:5px;margin-right:-4px}
.dot:last-of-type{margin-right:0}
.none{color:#000;font-style:italic}
.more{font-weight:700}
.day footer{border-top:2px solid #000;padding-top:8px;font-size:${portrait ? 24 : 20}px;font-weight:700;line-height:1.2}
.nomeal{font-weight:400;font-style:italic}
.tag{display:inline-block;background:#00a040;color:#fff;font-size:15px;font-weight:800;padding:2px 8px;border-radius:6px;margin-right:6px;vertical-align:2px;text-transform:uppercase}
.chores{border-top:4px solid #000;margin-top:14px;padding-top:14px;display:grid;grid-template-columns:repeat(${peopleShown.length},1fr);gap:20px}
.pc{display:flex;gap:12px;align-items:flex-start;min-width:0}
.av{flex:none;display:inline-grid;place-items:center;border-radius:50%;font-weight:800;border:3px solid #000;object-fit:cover}
.pn{font-size:24px;font-weight:800;margin-bottom:4px}
.pc ul{list-style:none}
.pc li{font-size:21px;display:flex;gap:8px;align-items:center;margin-bottom:5px}
.pc li.done{text-decoration:line-through}
.box{flex:none;width:22px;height:22px;border:3px solid #000;border-radius:5px;display:inline-grid;place-items:center;font-style:normal;font-size:16px;font-weight:900}
.done .box{background:#000;color:#fff}
.foot{font-size:16px;margin-top:10px;display:flex;justify-content:space-between}
</style></head><body><div class="wrap">
<div class="top"><div><div class="date">${LONGDAY[dt.getUTCDay()]}, ${MONTH[dt.getUTCMonth()]} ${dt.getUTCDate()}</div>
<div class="sub">${who ? `<span class="who">${avatar(who, 34, key)}${esc(who.name)}'s week</span>` : `<span class="who">${person === 'everyone' || person === 'all' ? 'Everyone\'s week' : 'The family calendar'}</span>`}${d.weather.now ? `<span>${esc(d.weather.now.text)}</span>` : ''}</div></div>
${d.weather.now ? `<div class="now">${weatherSvg(d.weather.now.icon, 76)}<div>${d.weather.now.temp}°<small>${esc(d.weather.place || '')}</small></div></div>` : ''}</div>
<div class="grid">${days.map(dayBlock).join('')}</div>
<div class="chores">${choreCols}</div>
<div class="foot"><span>famdash</span><span>Updated ${esc(updated)}</span></div>
</div></body></html>`;
}

export async function renderFrame(env, url, dashboardData) {
  const data = await dashboardData(env, { days: 7 });
  const html = frameHtml(data, {
    person: url.searchParams.get('p') || '',
    portrait: url.searchParams.get('orient') === 'portrait',
    key: url.searchParams.get('key') || '',
  });
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
}

export async function renderFramePng(env, url, key, ctx) {
  if (!env.BROWSER) return new Response('Picture rendering is not set up (no BROWSER binding).', { status: 501 });
  const person = (url.searchParams.get('p') || '').replace(/[^\w-]/g, '');
  const portrait = url.searchParams.get('orient') === 'portrait';
  const cacheKey = `framepng:${person || 'family'}:${portrait ? 'p' : 'l'}`;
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
    if (person) target.searchParams.set('p', person);
    if (portrait) target.searchParams.set('orient', 'portrait');
    target.searchParams.set('key', key);
    await page.goto(target.toString(), { waitUntil: 'networkidle0', timeout: 25000 });
    const png = await page.screenshot({ type: 'png' });
    ctx.waitUntil(env.FAMDASH.put(cacheKey, png, { metadata: { at: Date.now() }, expirationTtl: 86400 }));
    return new Response(png, { headers: { 'content-type': 'image/png', 'cache-control': 'no-store' } });
  } finally {
    await browser.close();
  }
}
