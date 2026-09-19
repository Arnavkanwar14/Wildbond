// D1 trample check: press an S-shaped trail into Sunmeadow, screenshot it pressed, then after the
// blades spring back (decay), and report frame times while the texture uploads every frame.
//   node scripts/browser.mjs scripts/checks/d1-trample.mjs
const OUT = process.env.WILDBOND_OUT || 'C:/Users/bifro/AppData/Local/Temp/claude/C--Users-bifro-OneDrive-Desktop-LegionFanController/1a539463-1f73-42e8-90d2-e767f8806d81/scratchpad';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLIP = { x: 0, y: 0, width: 1600, height: 755, scale: 0.5 };
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 180000);
  const setup = await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2); g.flying = true; g.debug.toggle(false); g.sky.hour = 12; g.sky.refreshEnvironment();
    const V = g.THREE.Vector3, cx = 142, cz = 92;
    g.fly.lookFrom(new V(cx, g.field.heightAt(cx, cz + 7) + 3.2, cz + 7), new V(cx, g.field.heightAt(cx, cz - 3) + 0.2, cz - 3));
    window.__trail = () => { for (let k = 0; k <= 60; k += 1) { const s = k / 60; const x = cx + Math.sin(s * 6.28) * 2.2, z = cz + 4 - s * 12; for (let f = 0; f < 20; f += 1) g.trample.stamp(x, z, g.trample.radius.apprentice, 1 / 60); } };
    window.__frames = (n) => new Promise((res) => { const ts = []; let last = performance.now(); const f = () => { const now = performance.now(); ts.push(now - last); last = now; if (ts.length < n) requestAnimationFrame(f); else { ts.sort((a, b) => a - b); res({ median: +ts[n >> 1].toFixed(1), p95: +ts[Math.floor(n * 0.95)].toFixed(1) }); } }; requestAnimationFrame(f); });
    return { programs: g.gfx.renderer._pipelines.programs.vertex.size }; })()`);
  await sleep(1500);
  await page.shot(`${OUT}/d1-before.png`, CLIP);
  const before = await page.eval('window.__frames(120)', 30000);
  await page.eval('window.__trail()');
  await sleep(250);
  await page.shot(`${OUT}/d1-pressed.png`, CLIP);
  const pressed = await page.eval('window.__frames(90)', 30000);
  await sleep(8000);
  await page.shot(`${OUT}/d1-sprung.png`, CLIP);
  const after = await page.eval('({ programs: window.wildbond.gfx.renderer._pipelines.programs.vertex.size })');
  return { setup, before, pressed, after };
}
