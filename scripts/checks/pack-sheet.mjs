// Stitches review/pack/<id>-<before|after>-<three|face>.png (from pack-compare.mjs) into sheets of
// five creatures: per row, before / after three-quarter, then before / after face close-up.
//   node scripts/browser.mjs scripts/checks/pack-sheet.mjs
import fs from 'node:fs';
const DIR = 'C:/dev/Wildbond/review/pack';
const IDS = 'cinderlet tuskit zephling embercoil scaldrin boulderhide mosstusk galefang duskmaw salamagnus thermarch airadon zaratusk zenithowl lunavore'.split(' ');
export default async function (page) {
  const out = [];
  for (let s = 0; s < IDS.length; s += 5) {
    const ids = IDS.slice(s, s + 5);
    const imgs = {};
    for (const id of ids) for (const t of ['before', 'after']) for (const v of ['three', 'face']) imgs[`${id}-${t}-${v}`] = fs.readFileSync(`${DIR}/${id}-${t}-${v}.png`).toString('base64');
    const b64 = await page.eval(`(async () => { const imgs = ${JSON.stringify(imgs)}; const ids = ${JSON.stringify(ids)};
      const W = 400, H = 300, top = 40, side = 120; const cv = new OffscreenCanvas(side + W * 4, top + H * ids.length); const x = cv.getContext('2d');
      x.fillStyle = '#16181c'; x.fillRect(0, 0, cv.width, cv.height); x.fillStyle = '#e8e8e8'; x.font = 'bold 20px sans-serif';
      ['Before (PNG)', 'After (packed)', 'Before (PNG)', 'After (packed)'].forEach((l, i) => x.fillText(l, side + i * W + 12, 27));
      for (let r = 0; r < ids.length; r += 1) {
        x.fillStyle = '#e8e8e8'; x.fillText(ids[r], 10, top + r * H + H / 2);
        const keys = ['before-three', 'after-three', 'before-face', 'after-face'];
        for (let c = 0; c < 4; c += 1) { const bm = await createImageBitmap(await (await fetch('data:image/png;base64,' + imgs[ids[r] + '-' + keys[c]])).blob()); x.drawImage(bm, side + c * W, top + r * H, W, H); }
        x.strokeStyle = '#16181c'; x.lineWidth = 4; x.beginPath(); x.moveTo(side + 2 * W, top + r * H); x.lineTo(side + 2 * W, top + (r + 1) * H); x.stroke();
      }
      const blob = await cv.convertToBlob({ type: 'image/png' }); const buf = new Uint8Array(await blob.arrayBuffer()); let s = ''; for (let i = 0; i < buf.length; i += 1) s += String.fromCharCode(buf[i]); return btoa(s); })()`, 120000);
    const file = `${DIR}/sheet-${s / 5 + 1}.png`;
    fs.writeFileSync(file, Buffer.from(b64, 'base64'));
    out.push(file);
  }
  return out;
}
