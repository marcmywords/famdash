// Photos from a shared Google Photos album link. Google offers no API for albums that
// another app made, so this reads the album's public share page and picks out its
// photo addresses (lh3.googleusercontent.com/pw/...). If Google changes that page,
// this is the part to fix.

const ALBUM_RE = /^https:\/\/(photos\.app\.goo\.gl\/[A-Za-z0-9]+\/?|photos\.google\.com\/(u\/\d+\/)?share\/[\w-]+(\?key=[\w-]+)?)$/;

export function cleanAlbumUrl(url) {
  const u = String(url || '').trim();
  if (!u) return '';
  if (!ALBUM_RE.test(u)) {
    throw new Error('That doesn\'t look like a shared Google Photos album link. It should start with https://photos.app.goo.gl/ or https://photos.google.com/share/.');
  }
  return u;
}

export function parseAlbum(html) {
  const seen = new Set();
  const photos = [];
  const re = /\["(https:\/\/lh3\.googleusercontent\.com\/(?:pw\/)?[A-Za-z0-9_-]{6,})",(\d+),(\d+)[,\]]/g;
  let m;
  while ((m = re.exec(html))) {
    if (seen.has(m[1])) continue;
    seen.add(m[1]);
    photos.push({ u: m[1], w: Number(m[2]), h: Number(m[3]) });
  }
  return photos;
}

const HEADERS = {
  'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
  'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'accept-language': 'en-US,en;q=0.9',
  // Skips Google's cookie consent page, which servers outside the US can get.
  'cookie': 'SOCS=CAI; CONSENT=YES+',
};
const ALLOWED = /^(photos\.app\.goo\.gl|photos\.google\.com|goo\.gl|consent\.google\.com|www\.google\.com|accounts\.google\.com)$/;

// Follows redirects by hand so each hop stays on Google, and so a page that redirects
// with script instead of a header still gets us to the album.
async function fetchAlbumPage(url, trace) {
  let target = url;
  for (let hop = 0; hop < 8; hop++) {
    const host = new URL(target).hostname;
    if (!ALLOWED.test(host)) throw new Error(`The album link went to ${host}, which isn't Google Photos.`);
    // Short links answer a plain client with a redirect, but a browser with a script page.
    const headers = host.endsWith('goo.gl') ? { 'user-agent': 'famdash/1.0', accept: '*/*' } : HEADERS;
    const res = await fetch(target, { redirect: 'manual', headers });
    trace.push(`${res.status} ${host}`);
    const loc = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && loc) { target = new URL(loc, target).toString(); continue; }
    const text = await res.text();
    if (host === 'photos.google.com' && res.ok) return text;
    // A page that points on to the album some other way (script, meta refresh, consent form).
    const flat = text.replace(/\\u002[fF]|\\\//g, '/').replace(/\\u003[dD]/g, '=').replace(/\\u0026/g, '&')
      .replace(/%3A/gi, ':').replace(/%2F/gi, '/').replace(/%3F/gi, '?').replace(/%3D/gi, '=');
    const m2 = /https:\/\/photos\.google\.com\/(?:u\/\d+\/)?share\/[A-Za-z0-9_-]+(?:\?key=[A-Za-z0-9_-]+)?/.exec(flat);
    if (m2) { target = m2[0]; continue; }
    const m = /https?:(?:\/|\\\/|\\u002F){2}photos\.google\.com(?:\/|\\\/|\\u002F)(?:u(?:\/|\\\/|\\u002F)\d+(?:\/|\\\/|\\u002F))?share(?:\/|\\\/|\\u002F)[A-Za-z0-9_-]+(?:\?key(?:=|\\u003d)[A-Za-z0-9_-]+)?/.exec(text);
    if (m) {
      target = m[0].replace(/\\u002F|\\\//g, '/').replace(/\\u003d/g, '=');
      continue;
    }
    if (!res.ok) throw new Error(`Google Photos answered ${res.status}. Check that the album is still shared with a link.`);
    const err = new Error(`The album link stopped at ${host} instead of the album.`);
    // Page shape for troubleshooting, with long ids blanked out.
    err.peek = text.replace(/[A-Za-z0-9_-]{16,}/g, '…').replace(/\s+/g, ' ').slice(0, 3000);
    throw err;
  }
  throw new Error('The album link redirected too many times.');
}

export async function getAlbum(url, trace = []) {
  const html = await fetchAlbumPage(url, trace);
  const photos = parseAlbum(html);
  if (!photos.length) throw new Error('No photos found. Check that the album is shared with a link and has photos in it.');
  return photos.slice(0, 500);
}
