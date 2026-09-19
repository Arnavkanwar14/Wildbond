// D2 check: leaf-card canopies. Screenshots of a forest close-up, Mossglen and the village
// vista; frame time with cards on vs off alternated in ONE session (bench noise); programs.
//   node scripts/browser.mjs scripts/checks/d2-trees.mjs
const OUT = process.env.WILDBOND_OUT || 'C:/Users/bifro/AppData/Local/Temp/claude/C--Users-bifro-OneDrive-Desktop-LegionFanController/1a539463-1f73-42e8-90d2-e767f8806d81/scratchpad';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLIP = { x: 0, y: 0, width: 1600, height: 755, scale: 0.5 };
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 180000);
  const info = await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2); g.flying = true; g.debug.toggle(false); g.sky.hour = 12; g.sky.refreshEnvironment();
    const V = g.THREE.Vector3;
    window.__at = (fx, fy, fz, tx, ty, tz) => { g.fly.lookFrom(new V(fx, g.field.heightAt(fx, fz) + fy, fz), new V(tx, g.field.heightAt(tx, tz) + ty, tz)); g.gfx.grade.snap(g.field.zoneAt(fx, fz)?.id ?? null); };
    window.__cards = (v) => { for (const m of g.forest.group.children) if (m.name.startsWith('cards')) m.visible = v; };
    window.__frames = (n) => new Promise((res) => { const ts = []; let last = performance.now(); const f = () => { const now = performance.now(); ts.push(now - last); last = now; if (ts.length < n) requestAnimationFrame(f); else { ts.sort((a, b) => a - b); res(+ts[n >> 1].toFixed(1)); } }; requestAnimationFrame(f); });
    const oak = g.forest.placements.find((p) => p.variant === 'oak' && Math.hypot(p.x + 150, p.z - 66) < 40);
    window.__oak = oak;
    const pine = g.forest.placements.find((p) => p.variant === 'pine'); window.__pine = pine; const near = (v, x, z) => g.forest.placements.filter((p) => p.variant === v).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0]; const bush = near('bush', -150, 66); window.__bush = bush;
    return { counts: g.forest.counts, meshes: g.forest.meshes, programs: g.gfx.renderer._pipelines.programs.vertex.size, oak: oak && [oak.x, oak.z].map((v) => +v.toFixed(1)) }; })()`);
  const out = { info };
  if (!info.oak) return out;
  const views = {
    close: 'window.__at(__oak.x + 12, 2.5, __oak.z + 9, __oak.x, 7, __oak.z)',
    mossglen: 'window.__at(-141, 2.1, 77, -150, 1.2, 66)',
    vista: 'window.__at(40, 9, 190, 10, 3, 120)',
    pines: 'window.__at(__pine.x + 14, 3, __pine.z + 10, __pine.x, 8, __pine.z)',
    bush: 'window.__at(__bush.x + 5, 1.8, __bush.z + 4, __bush.x, 0.6, __bush.z)',
  };
  for (const [k, code] of Object.entries(views)) {
    await page.eval(code); await sleep(1500);
    await page.shot(`${OUT}/d2-${k}.png`, CLIP);
    const on = [], off = [];
    for (let i = 0; i < 3; i += 1) {
      await page.eval('window.__cards(true)'); await sleep(300); on.push(await page.eval('window.__frames(60)', 30000));
      await page.eval('window.__cards(false)'); await sleep(300); off.push(await page.eval('window.__frames(60)', 30000));
    }
    await page.eval('window.__cards(true)');
    out[k] = { on, off };
  }
  out.programsAfter = await page.eval('window.wildbond.gfx.renderer._pipelines.programs.vertex.size');
  out.errors = page.console.filter((l) => /error|warn/i.test(l)).slice(0, 8);
  return out;
}
