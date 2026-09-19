// D3 hillshade: the whole heightfield lit from the north-west (live field and a fresh rebuild), as two
// PNGs - gullies show up here long before they read in a hazy in-game view.
//   node scripts/browser.mjs scripts/checks/d3-hillshade.mjs
import { writeFileSync } from 'node:fs';
const OUT = process.env.WILDBOND_OUT || 'C:/Users/bifro/AppData/Local/Temp/claude/C--Users-bifro-OneDrive-Desktop-LegionFanController/2151f562-bcdb-401c-b304-1393aee159eb/scratchpad';
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.field', 300000);
  const res = await page.eval(`(async () => {
    const { buildHeightfield } = await import('/src/world/heightfield.js');
    const cfg = (await import('/data/hearthvale.json')).default;
    const shade = (f) => { const n = f.verts, cv = document.createElement('canvas'); cv.width = cv.height = n; const ctx = cv.getContext('2d'); const img = ctx.createImageData(n, n);
      for (let r = 1; r < n - 1; r += 1) for (let c = 1; c < n - 1; c += 1) { const i = r * n + c; const gx = (f.heights[i + 1] - f.heights[i - 1]) / 2, gz = (f.heights[i + n] - f.heights[i - n]) / 2;
        const len = Math.hypot(gx, 1, gz); const l = Math.max(0, (-gx * -0.6 + 1 * 0.6 + -gz * -0.5) / len / Math.hypot(0.6, 0.6, 0.5)); const v = Math.round(255 * Math.min(1, l)); const k = i * 4; img.data[k] = img.data[k + 1] = img.data[k + 2] = v; img.data[k + 3] = 255; }
      ctx.putImageData(img, 0, 0); return cv.toDataURL('image/png'); };
    const eroded = window.wildbond.field;
    const plain = buildHeightfield(cfg);
    let maxDiff = 0; for (let i = 0; i < eroded.heights.length; i += 1) maxDiff = Math.max(maxDiff, Math.abs(eroded.heights[i] - plain.heights[i]));
    return { eroded: shade(eroded), plain: shade(plain), maxDiff };
  })()`, 120000);
  for (const k of ['eroded', 'plain']) writeFileSync(`${OUT}/hill-${k}.png`, Buffer.from(res[k].split(',')[1], 'base64'));
  return { maxDiff: res.maxDiff };
}
