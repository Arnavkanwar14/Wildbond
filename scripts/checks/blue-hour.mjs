// Blue hour (docs/NEXT-PLAN.md Stage 2 item 2): SkyMesh goes near-black once the sun is below the
// horizon. Shoots the sky toward the sunset and away from it at evening sun elevations, clear
// weather, and measures the mean colour of the top half of each shot (the sky).
//   node scripts/browser.mjs scripts/checks/blue-hour.mjs        (WILDBOND_TAG names the shots)
const OUT = process.env.WILDBOND_OUT || 'C:/Users/Arnav/AppData/Local/Temp/claude/audit';
const TAG = process.env.WILDBOND_TAG || 'now';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLIP = { x: 0, y: 0, width: 1600, height: 755, scale: 0.4 };
const ELEVATIONS = [2, 0, -1, -2, -3, -4, -6, -8, -10];
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2); g.debug.toggle(false);
    const V = g.THREE.Vector3; g.player.placeAt(new V(150, g.field.heightAt(150, 110), 110), Math.PI); g.weatherSystem.force('clear', true);
    // Evening hour for a sun elevation: elevation = max * sin((h - 6) / 12 * PI), past 18:00 it is negative.
    window.__hourFor = (e) => 18 + (12 / Math.PI) * Math.asin(-e / g.sky.constructor.maxElevation);
    window.__look = (towardSun) => { const c = g.gfx.camera; const p = g.player.position; g.player.cameraLocked = true;
      const d = g.sky.sunDir.clone(); d.y = 0; d.normalize(); if (!towardSun) d.negate();
      c.position.set(p.x, p.y + 2, p.z); c.lookAt(p.x + d.x * 10, p.y + 2 + 3.2, p.z + d.z * 10); }; })()`, 60000);
  const maxEl = await page.eval(`(() => { const g = window.wildbond; const h0 = g.sky.hour; g.sky.hour = 12; const m = g.sky.elevation; g.sky.hour = h0; return m; })()`);
  await page.eval(`window.wildbond.sky.constructor.maxElevation = ${maxEl}`);
  await sleep(2000);
  const { readFileSync } = await import('node:fs');
  const skyMean = async (file) => {
    const b64 = readFileSync(file).toString('base64');
    return page.eval(`(async () => { const blob = await (await fetch('data:image/png;base64,${b64}')).blob();
      const bmp = await createImageBitmap(blob); const c = new OffscreenCanvas(bmp.width, bmp.height); const x = c.getContext('2d');
      x.drawImage(bmp, 0, 0); const d = x.getImageData(0, 0, bmp.width, bmp.height >> 1).data; const s = [0, 0, 0];
      for (let i = 0; i < d.length; i += 4) { s[0] += d[i]; s[1] += d[i + 1]; s[2] += d[i + 2]; }
      const n = d.length / 4; return s.map((v) => Math.round(v / n)); })()`, 60000);
  };
  const rows = [];
  for (const e of ELEVATIONS) {
    await page.eval(`(() => { const g = window.wildbond; g.sky.hour = window.__hourFor(${e}); g.sky.update(g.player.position); g.sky.refreshEnvironment(); })()`);
    const row = { elevation: e, hour: +(await page.eval('window.wildbond.sky.hour')).toFixed(2) };
    for (const toward of [true, false]) {
      await page.eval(`window.__look(${toward})`); await sleep(700);
      const file = `${OUT}/blue-${TAG}-${toward ? 'sun' : 'away'}-${e}.png`;
      await page.shot(file, CLIP);
      row[toward ? 'sun' : 'away'] = await skyMean(file);
    }
    rows.push(row);
  }
  await page.eval('window.wildbond.player.cameraLocked = false');
  const ms = await page.eval(`(async () => { const g = window.wildbond; g.sky.hour = window.__hourFor(-3); window.__look(true);
    const ts = []; let last = performance.now(); await new Promise((res) => { const f = () => { const now = performance.now(); ts.push(now - last); last = now; if (ts.length < 60) requestAnimationFrame(f); else res(); }; requestAnimationFrame(f); });
    ts.sort((a, b) => a - b); return +ts[30].toFixed(1); })()`, 60000);
  return { maxElevation: +maxEl.toFixed(1), rows, msAtMinus3: ms, errors: page.console.filter((l) => /error/i.test(l)).slice(0, 5) };
}
