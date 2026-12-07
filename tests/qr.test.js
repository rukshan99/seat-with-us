import { test } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import jsQR from 'jsqr';
import { fileURLToPath } from 'node:url';
import { SITE_URL } from '../src/events.js';

/** Decode a generated QR image, the way a phone camera would. */
async function decode(file, { width, blur } = {}) {
  let image = sharp(fileURLToPath(new URL(`../public/qr/${file}`, import.meta.url)));
  if (width) image = image.resize({ width });
  if (blur) image = image.blur(blur);
  const { data, info } = await image
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return jsQR(new Uint8ClampedArray(data), info.width, info.height)?.data;
}

for (const [file, url] of [
  ['wedding.png', `${SITE_URL}wedding/`],
  ['homecoming.png', `${SITE_URL}homecoming/`],
  ['site.png', SITE_URL],
  ['print/wedding-sign.png', `${SITE_URL}wedding/`],
  ['print/homecoming-sign.png', `${SITE_URL}homecoming/`],
  ['print/wedding-poster.png', `${SITE_URL}wedding/`],
  ['print/homecoming-poster.png', `${SITE_URL}homecoming/`],
]) {
  test(`${file} scans to ${url}`, async () => {
    assert.equal(await decode(file), url, 'QR is stale: run `npm run qr`');
  });
}

// A phone a couple of metres from an entrance poster sees it small and a little
// soft: shrink the whole poster to 360 px wide and blur it, then scan again.
for (const event of ['wedding', 'homecoming']) {
  test(`${event} poster still scans from a distance`, async () => {
    assert.equal(await decode(`print/${event}-poster.png`, { width: 360, blur: 0.8 }), `${SITE_URL}${event}/`);
  });
}
