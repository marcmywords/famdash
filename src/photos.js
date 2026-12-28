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

export async function getAlbum(url) {
  const res = await fetch(url, {
    redirect: 'follow',
    headers: {
      'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36',
      'accept-language': 'en-US,en;q=0.9',
    },
  });
  const final = new URL(res.url || url);
  if (final.hostname !== 'photos.google.com') throw new Error('The album link didn\'t lead to Google Photos.');
  if (!res.ok) throw new Error(`Google Photos answered ${res.status}. Check that the album is still shared.`);
  const photos = parseAlbum(await res.text());
  if (!photos.length) throw new Error('No photos found. Check that the album is shared with a link and has photos in it.');
  return photos.slice(0, 500);
}
