// Weather from the US National Weather Service (api.weather.gov). Free, no key, and it is
// the forecast the local NWS office  actually issues.
import { todayIn } from './dates.js';

const UA = 'famdash family dashboard (github.com/marcmywords/famdash)';

async function nws(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/geo+json' } });
  if (!res.ok) throw new Error(`Weather service answered ${res.status}`);
  return res.json();
}

export function iconFor(text = '', isDay = true) {
  const t = text.toLowerCase();
  if (/thunder/.test(t)) return 'storm';
  if (/snow|flurr|sleet|ice|freezing/.test(t)) return 'snow';
  if (/rain|shower|drizzle/.test(t)) return 'rain';
  if (/fog|haze|smoke/.test(t)) return 'fog';
  if (/partly|mostly sunny|mostly clear|few clouds/.test(t)) return isDay ? 'partly' : 'partly-night';
  if (/cloud|overcast/.test(t)) return 'cloud';
  if (/wind|breez/.test(t)) return 'wind';
  if (/sunny|clear/.test(t)) return isDay ? 'sun' : 'moon';
  return 'cloud';
}

export async function getWeather(env) {
  const lat = env.LAT;
  const lon = env.LON;
  if (!lat || !lon) throw new Error('Set LAT and LON in wrangler.jsonc');
  const tz = env.TZ || 'America/Los_Angeles';
  const point = await nws(`https://api.weather.gov/points/${lat},${lon}`);
  const props = point.properties;
  const [daily, hourly] = await Promise.all([nws(props.forecast), nws(props.forecastHourly)]);

  const days = {};
  for (const p of daily.properties.periods) {
    const date = todayIn(tz, new Date(p.startTime));
    const d = (days[date] ||= { date });
    if (p.isDaytime) {
      d.high = p.temperature;
      d.text = p.shortForecast;
      d.detail = p.detailedForecast;
      d.icon = iconFor(p.shortForecast, true);
      d.rain = p.probabilityOfPrecipitation?.value ?? null;
      d.name = p.name;
    } else {
      d.low = p.temperature;
      if (!d.text) { d.text = p.shortForecast; d.icon = iconFor(p.shortForecast, false); d.detail = p.detailedForecast; d.name = p.name; }
      d.nightRain = p.probabilityOfPrecipitation?.value ?? null;
    }
  }
  // In the evening the forecast drops today's daytime period, which takes today's high with it.
  // So today's daytime forecast is kept in storage while it's there (saved only when it
  // changes, a handful of times a day) and put back once it has dropped out.
  const today = todayIn(tz);
  const t = days[today];
  if (env.FAMDASH && t) {
    const keep = ['high', 'text', 'detail', 'icon', 'rain', 'name'];
    if (t.high != null) {
      const snap = { date: today };
      keep.forEach((k) => { snap[k] = t[k]; });
      const old = await env.FAMDASH.get('wxday', 'json').catch(() => null);
      if (JSON.stringify(old) !== JSON.stringify(snap)) await env.FAMDASH.put('wxday', JSON.stringify(snap), { expirationTtl: 3 * 86400 }).catch(() => {});
    } else {
      const old = await env.FAMDASH.get('wxday', 'json').catch(() => null);
      if (old && old.date === today) keep.forEach((k) => { if (old[k] != null) t[k] = old[k]; });
    }
  }
  const hours = hourly.properties.periods || [];
  const h = hours[0];
  // Every third hour after this one (9 AM, noon, 3 PM...), for the frame's hourly list.
  const steps = hours.slice(1).filter((p) => +p.startTime.slice(11, 13) % 3 === 0).slice(0, 8).map((p) => ({
    t: p.startTime, hour: +p.startTime.slice(11, 13), temp: p.temperature, text: p.shortForecast,
    icon: iconFor(p.shortForecast, p.isDaytime), rain: p.probabilityOfPrecipitation?.value ?? null,
  }));
  return {
    place: `${props.relativeLocation?.properties?.city || ''}, ${props.relativeLocation?.properties?.state || ''}`,
    updated: daily.properties.updateTime || daily.properties.updated,
    now: h ? { temp: h.temperature, text: h.shortForecast, icon: iconFor(h.shortForecast, h.isDaytime), rain: h.probabilityOfPrecipitation?.value ?? null } : null,
    days: Object.values(days).sort((a, b) => (a.date < b.date ? -1 : 1)),
    hourly: steps,
  };
}
