// Captures promo.html frame by frame. `node render.mjs stills` for one frame per scene,
// `node render.mjs` for all 450 frames into frames/ (encode them with ffmpeg).
import { chromium } from 'playwright';
import { mkdirSync } from 'fs';
const stills = process.argv[2] === 'stills';
const b = await chromium.launch({ args: ['--allow-file-access-from-files'] });
const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await p.goto(new URL('promo.html', import.meta.url).href);
await p.evaluate(async () => {
  await Promise.all(['700 100px Oswald', '600 40px Oswald'].map((f) => document.fonts.load(f)));
  await document.fonts.ready;
  await Promise.all([...document.images].map((i) => i.decode()));
});
console.log('oswald', await p.evaluate(() => document.fonts.check('700 100px Oswald')));
if (stills) {
  for (const [i, t] of [1.6, 4.6, 7.6, 10.6, 13.6].entries()) {
    await p.evaluate((t) => seek(t), t);
    await p.screenshot({ path: `still${i}.png` });
  }
} else {
  mkdirSync('frames', { recursive: true });
  for (let f = 0; f < 450; f++) {
    await p.evaluate((t) => seek(t), f / 30);
    await p.screenshot({ path: `frames/${String(f).padStart(3, '0')}.jpg`, type: 'jpeg', quality: 94 });
  }
}
await b.close();
