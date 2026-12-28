// The Frame TV picture: /tv.jpg is a 3840x2160 JPEG of the real dashboard, for Samsung Frame Art Mode.
// tools/frame-sender fetches it on a schedule and uploads it to the TV over the home network.
//   /tv.jpg              the Family calendar
//   /tv.jpg?p=ID         one person (or p=everyone)
//   /tv.jpg?photos=1     a photo from the shared album with the week across the bottom
//   &maxAge=SECONDS      how old a cached picture may be (60 to 3600, default 600)
// Made with Cloudflare Browser Rendering, like /frame.png. The family key reaches the page as a cookie,
// so it never shows up in an address.

const W = 1536, H = 864, SCALE = 2.5; // CSS size of the page, drawn 2.5x (3840x2160), so text reads from the couch

export async function renderTvJpg(env, url, key, ctx) {
  if (!env.BROWSER) return new Response('Picture rendering is not set up (no BROWSER binding).', { status: 501 });
  const person = (url.searchParams.get('p') || '').replace(/[^\w-]/g, '').slice(0, 40);
  const photos = url.searchParams.get('photos') === '1';
  const cacheKey = `tvjpg:${photos ? 'photos' : person || 'family'}`;
  const maxAge = Math.min(3600, Math.max(60, Number(url.searchParams.get('maxAge')) || 600));
  const { value, metadata } = await env.FAMDASH.getWithMetadata(cacheKey, 'arrayBuffer');
  if (value && metadata && Date.now() - metadata.at < maxAge * 1000) {
    return new Response(value, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'no-store', 'x-famdash-cached': '1' } });
  }

  const { default: puppeteer } = await import('@cloudflare/puppeteer');
  let browser;
  try {
    browser = await puppeteer.launch(env.BROWSER);
  } catch (err) {
    // Browser Rendering is busy or over its limit: hand back the last picture rather than nothing
    if (value) return new Response(value, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'no-store', 'x-famdash-cached': 'stale' } });
    return new Response(`Couldn't make the picture right now: ${err.message || err}`, { status: 503 });
  }
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: W, height: H, deviceScaleFactor: SCALE });
    await page.setCookie({ name: 'famdash_key', value: encodeURIComponent(key), domain: url.hostname, path: '/', secure: true, httpOnly: true });
    const target = new URL('/', url.origin);
    target.searchParams.set('art', '1');
    if (person) target.searchParams.set('p', person);
    if (photos) target.searchParams.set('photos', '1');
    await page.goto(target.toString(), { waitUntil: 'networkidle0', timeout: 25000 });
    try {
      await page.waitForFunction('window.famdashReady === true', { timeout: 15000 });
    } catch {
      return new Response('The dashboard did not finish loading, so no picture was made.', { status: 502 });
    }
    await page.evaluate(() => document.fonts.ready);
    await new Promise((r) => setTimeout(r, 300)); // a moment for the last paint
    const jpg = await page.screenshot({ type: 'jpeg', quality: 88 });
    ctx.waitUntil(env.FAMDASH.put(cacheKey, jpg, { metadata: { at: Date.now() }, expirationTtl: 86400 }));
    return new Response(jpg, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'no-store' } });
  } finally {
    await browser.close();
  }
}
