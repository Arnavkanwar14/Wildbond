// Phase A check: boots clean, noon is not white, blue hour is not black, stars at night, an
// anti-aliased roof edge, and the frame budget. Metrics are read back from the canvas in-page.
//   node scripts/browser.mjs scripts/checks/a-image.mjs
const OUT = process.env.WILDBOND_OUT || 'C:/Users/bifro/AppData/Local/Temp/claude/C--Users-bifro-OneDrive-Desktop-LegionFanController/1a539463-1f73-42e8-90d2-e767f8806d81/scratchpad';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const WIDE = { x: 0, y: 0, width: 1600, height: 755, scale: 0.5 };

const SETUP = `(() => {
  const g = window.wildbond;
  g.loop.stop(); g.debug.toggle(false);
  if (g.prologue.active) g.prologue.choose(2);
  g.flying = true;
  window.__look = (cx, cz, hour) => {
    const V = g.THREE.Vector3;
    const from = new V(cx + 9, 0, cz + 11); from.y = g.field.heightAt(from.x, from.z) + 2.1;
    g.fly.lookFrom(from, new V(cx, g.field.heightAt(cx, cz) + 1.2, cz));
    g.sky.hour = hour; g.sky.update(g.gfx.camera.position); g.sky.refreshEnvironment(); g.village.update(0, g.sky.isNight);
    g.gfx.grade.snap(g.field.zoneAt(cx, cz)?.id ?? null);
  };
  window.__vista = (hour) => { const V = g.THREE.Vector3; g.fly.lookFrom(new V(40, g.field.heightAt(40, 190) + 9, 190), new V(10, g.field.heightAt(10, 120) + 3, 120)); g.sky.hour = hour; g.sky.update(g.gfx.camera.position); g.sky.refreshEnvironment(); g.village.update(0, g.sky.isNight); g.gfx.grade.snap('emberwick'); };
  window.__metrics = async (region) => {
    const c = g.gfx.renderer.domElement;
    for (let k = 0; k < 2; k += 1) { g.grass.update(g.gfx.camera.position, g.sky.sunDir); g.gfx.render(); }
    const w = c.width, h = c.height;
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const ctx = cv.getContext('2d'); ctx.drawImage(c, 0, 0);
    const r = region || { x: 0, y: 0, w, h };
    const d = ctx.getImageData(r.x, r.y, r.w, r.h).data;
    let luma = 0, sat = 0, blueMinusRed = 0, bright = 0, n = 0;
    for (let i = 0; i < d.length; i += 16) {
      const R = d[i] / 255, G = d[i + 1] / 255, B = d[i + 2] / 255;
      const mx = Math.max(R, G, B), mn = Math.min(R, G, B);
      const L = 0.2126 * R + 0.7152 * G + 0.0722 * B;
      luma += L; sat += mx ? (mx - mn) / mx : 0; blueMinusRed += B - R; if (L > 0.5) bright += 1; n += 1;
    }
    return { luma: +(luma / n).toFixed(3), sat: +(sat / n).toFixed(3), blueMinusRed: +(blueMinusRed / n).toFixed(3), brightPx: bright * 4, n };
  };
  return { w: g.gfx.renderer.domElement.width, h: g.gfx.renderer.domElement.height };
})()`;

export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.loop', 120000);
  const out = { errors: [] };
  out.canvas = await page.eval(SETUP);
  await sleep(300);
  const top = { x: 0, y: 0, w: out.canvas.w, h: Math.floor(out.canvas.h * 0.25) };
  const topHalf = { x: 0, y: 0, w: out.canvas.w, h: Math.floor(out.canvas.h * 0.5) };

  await page.eval('window.__look(142, 92, 12)'); await sleep(500);
  out.noonSunmeadow = await page.eval('window.__metrics()', 30000);
  out.noonSunmeadowSky = await page.eval(`window.__metrics(${JSON.stringify(top)})`, 30000);
  await page.shot(`${OUT}/a-sunmeadow-12.png`, WIDE);
  await page.eval('window.__look(-150, 66, 12)'); await sleep(500);
  out.noonMossglen = await page.eval('window.__metrics()', 30000);
  await page.shot(`${OUT}/a-mossglen-12.png`, WIDE);

  for (const hour of [17.4, 18.1, 18.6, 22]) {
    await page.eval(`window.__vista(${hour})`); await sleep(500);
    out[`vista${hour}`] = await page.eval(`window.__metrics(${JSON.stringify(topHalf)})`, 30000);
    await page.shot(`${OUT}/a-vista-${hour}.png`, WIDE);
  }
  await page.eval('window.__vista(12)'); await page.eval('window.__metrics()', 30000); await sleep(300);
  await page.shot(`${OUT}/a-edge.png`, { x: 560, y: 40, width: 220, height: 140, scale: 3 });

  out.bench = await page.eval('(async () => { const g = window.wildbond; window.__vista(10); await g.bench(10); return g.bench(120); })()', 120000);
  out.programs = await page.eval('(() => { const p = window.wildbond.gfx.renderer._pipelines; return { vertex: p.programs.vertex.size, fragment: p.programs.fragment.size }; })()');
  out.errors = page.console.filter((l) => /exception|error/i.test(l)).slice(0, 8);
  out.verdict = {
    noonNotWhite: out.noonSunmeadow.luma <= 0.68 && out.noonSunmeadowSky.blueMinusRed >= 0.15,
    zonesDiffer: Math.abs(out.noonSunmeadow.sat - out.noonMossglen.sat) >= 0.08 || Math.abs(out.noonSunmeadow.blueMinusRed - out.noonMossglen.blueMinusRed) >= 0.08,
    blueHourLit: out['vista18.1'].luma >= 0.06 && out['vista18.6'].luma >= 0.06,
    stars: out.vista22.brightPx >= 200,
    budget: out.bench.frameP95Ms <= 16.7,
  };
  return out;
}
