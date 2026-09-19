// Tone check: noon views of each meadow-ish zone with the loop running (the scene pass only draws
// on loop frames). Reports mean RGB, saturation and a yellow index (R+G)/2-B for the ground half.
//   node scripts/browser.mjs scripts/checks/tone.mjs
const OUT = process.env.WILDBOND_OUT || 'C:/Users/bifro/AppData/Local/Temp/claude/C--Users-bifro-OneDrive-Desktop-LegionFanController/1a539463-1f73-42e8-90d2-e767f8806d81/scratchpad';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const VIEWS = { sunmeadow: [142, 92], mossglen: [-150, 66], emberwick: [10, 150] };
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 180000);
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2); g.flying = true; g.debug.toggle(false);
    window.__look = (cx, cz, hour) => { const V = g.THREE.Vector3; const from = new V(cx + 9, 0, cz + 11); from.y = g.field.heightAt(from.x, from.z) + 2.1;
      g.fly.lookFrom(from, new V(cx, g.field.heightAt(cx, cz) + 1.2, cz)); g.sky.hour = hour; g.sky.refreshEnvironment(); g.gfx.grade.snap(g.field.zoneAt(cx, cz)?.id ?? null); };
    window.__m = () => { const c = g.gfx.renderer.domElement; const cv = document.createElement('canvas'); cv.width = c.width; cv.height = c.height;
      const ctx = cv.getContext('2d'); ctx.drawImage(c, 0, 0); const h = c.height; const d = ctx.getImageData(0, Math.floor(h * 0.5), c.width, Math.floor(h * 0.5)).data;
      let R = 0, G = 0, B = 0, s = 0, n = 0; for (let i = 0; i < d.length; i += 16) { const r = d[i] / 255, gg = d[i + 1] / 255, b = d[i + 2] / 255; R += r; G += gg; B += b; const mx = Math.max(r, gg, b); s += mx ? (mx - Math.min(r, gg, b)) / mx : 0; n += 1; }
      R /= n; G /= n; B /= n; return { R: +R.toFixed(3), G: +G.toFixed(3), B: +B.toFixed(3), sat: +(s / n).toFixed(3), yellow: +((R + G) / 2 - B).toFixed(3), gMinusR: +(G - R).toFixed(3) }; };
  })()`);
  const out = {};
  for (const [id, [x, z]] of Object.entries(VIEWS)) {
    await page.eval(`window.__look(${x}, ${z}, 12)`); await sleep(1500);
    out[id] = await page.eval('window.__m()'); await page.shot(`${OUT}/tone-${id}.png`, { x: 0, y: 0, width: 1600, height: 755, scale: 0.5 });
  }
  return out;
}
