// D5 water: river views at noon (low bank, high overview, near the bridge) and golden hour, plus
// frame time with the river shown vs hidden (one session). WILDBOND_TAG=before|after.
//   node scripts/browser.mjs scripts/checks/d5-water.mjs
const OUT = process.env.WILDBOND_OUT || 'C:/Users/bifro/AppData/Local/Temp/claude/C--Users-bifro-OneDrive-Desktop-LegionFanController/2151f562-bcdb-401c-b304-1393aee159eb/scratchpad';
const TAG = process.env.WILDBOND_TAG || 'after';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLIP = { x: 0, y: 0, width: 1600, height: 755, scale: 0.5 };
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2); g.flying = true; g.debug.toggle(false);
    const V = g.THREE.Vector3; const pts = g.field.cfg.river.points;
    window.__rp = (t) => { const i = Math.min(pts.length - 2, Math.floor(t * (pts.length - 1))); const f = t * (pts.length - 1) - i; return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f]; };
    window.__at = (fx, fy, fz, tx, ty, tz, hour) => { g.sky.hour = hour; g.sky.refreshEnvironment(); g.fly.lookFrom(new V(fx, g.field.heightAt(fx, fz) + fy, fz), new V(tx, g.field.heightAt(tx, tz) + ty, tz)); g.gfx.grade.snap(g.field.zoneAt(fx, fz)?.id ?? null); };
    window.__frames = (n) => new Promise((res) => { const ts = []; let last = performance.now(); const f = () => { const now = performance.now(); ts.push(now - last); last = now; if (ts.length < n) requestAnimationFrame(f); else { ts.sort((a, b) => a - b); res(+ts[n >> 1].toFixed(1)); } }; requestAnimationFrame(f); }); })()`, 60000);
  const views = {
    bank: `(() => { const [x, z] = __rp(0.45), [x2, z2] = __rp(0.52); __at(x + 9, 1.6, z + 2, x2, 0, z2, 12); })()`,
    over: `(() => { const [x, z] = __rp(0.3), [x2, z2] = __rp(0.5); __at(x + 18, 14, z, x2, 0, z2, 12); })()`,
    source: `(() => { const [x, z] = __rp(0.1), [x2, z2] = __rp(0.0); __at(x + 7, 7, z, x2, 7, z2, 12); })()`,
    golden: `(() => { const [x, z] = __rp(0.45), [x2, z2] = __rp(0.55); __at(x + 9, 1.8, z + 2, x2, 0, z2, 17.6); })()`,
  };
  const out = {};
  for (const [k, code] of Object.entries(views)) {
    await page.eval(code, 60000); await sleep(2500);
    await page.shot(`${OUT}/d5-${TAG}-${k}.png`, CLIP);
  }
  await page.eval(views.bank); await sleep(1500);
  const on = [], off = [];
  for (let i = 0; i < 3; i += 1) {
    await page.eval('window.wildbond.river.mesh.visible = true'); await sleep(300); on.push(await page.eval('window.__frames(60)', 60000));
    await page.eval('window.wildbond.river.mesh.visible = false'); await sleep(300); off.push(await page.eval('window.__frames(60)', 60000));
  }
  await page.eval('window.wildbond.river.mesh.visible = true');
  out.bank = { on, off };
  out.errors = page.console.filter((l) => /error/i.test(l)).slice(0, 5);
  return out;
}
