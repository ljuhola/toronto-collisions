// Rebuild the site icons from frontend/favicon.svg (the source of truth): frontend/favicon.ico (a 16 px and a 32 px PNG inside an ICO file) and
// frontend/apple-touch-icon.png (180 px, a full square: iOS rounds the corners itself and has no transparency).
//   node scripts/make_icons.mjs        (needs Playwright's Chromium: `npm install` and `npx playwright install chromium` in tests/e2e)
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const require = createRequire(new URL('../tests/e2e/', import.meta.url));
const { chromium } = require('playwright');
const FRONT = fileURLToPath(new URL('../frontend/', import.meta.url));
const svg = readFileSync(`${FRONT}favicon.svg`, 'utf8');
const square = svg.replace(/ rx="[0-9.]+"/, '');                                  // the apple icon has no rounded corners

const browser = await chromium.launch();
const page = await (await browser.newContext({ deviceScaleFactor: 1, viewport: { width: 400, height: 400 } })).newPage();
async function raster(source, size, transparent) {
  await page.setContent(`<body style="margin:0;background:${transparent ? 'transparent' : '#fff'}"><div id=i style="width:${size}px;height:${size}px">${source.replace('<svg ', `<svg width="${size}" height="${size}" `)}</div></body>`);
  return page.locator('#i').screenshot({ omitBackground: transparent });
}
const images = [[16, await raster(svg, 16, true)], [32, await raster(svg, 32, true)]];
writeFileSync(`${FRONT}apple-touch-icon.png`, await raster(square, 180, false));

const head = Buffer.alloc(6); head.writeUInt16LE(1, 2); head.writeUInt16LE(images.length, 4);          // ICO header: type 1 (icon), image count
let offset = 6 + 16 * images.length; const entries = [];
for (const [size, png] of images) {
  const e = Buffer.alloc(16); e.writeUInt8(size, 0); e.writeUInt8(size, 1); e.writeUInt16LE(1, 4); e.writeUInt16LE(32, 6); e.writeUInt32LE(png.length, 8); e.writeUInt32LE(offset, 12);
  entries.push(e); offset += png.length;
}
writeFileSync(`${FRONT}favicon.ico`, Buffer.concat([head, ...entries, ...images.map(([, png]) => png)]));
await browser.close();
console.log('wrote frontend/favicon.ico and frontend/apple-touch-icon.png from frontend/favicon.svg');
