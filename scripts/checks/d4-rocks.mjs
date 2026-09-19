// D4 check: rock counts per variant, screenshots of the river bank, a rocky slope, the Boulder
// Gate wall and a meadow, and frame time with rocks shown vs hidden (one session, alternating).
//   node scripts/browser.mjs scripts/checks/d4-rocks.mjs
const OUT = process.env.WILDBOND_OUT || 'C:/Users/bifro/AppData/Local/Temp/claude/C--Users-bifro-OneDrive-Desktop-LegionFanController/2151f562-bcdb-401c-b304-1393aee159eb/scratchpad';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLIP = { x: 0, y: 0, width: 1600, height: 755, scale: 0.5 };
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  const info = await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2); g.flying = true; g.debug.toggle(false); g.sky.hour = 11; g.sky.refreshEnvironment();
    const V = g.THREE.Vector3;
    window.__at = (fx, fy, fz, tx, ty, tz) => { g.fly.lookFrom(new V(fx, g.field.heightAt(fx, fz) + fy, fz), new V(tx, g.field.heightAt(tx, tz) + ty, tz)); g.gfx.grade.snap(g.field.zoneAt(fx, fz)?.id ?? null); };
    window.__rocks = (v) => { for (const m of g.forest.group.children) if (m.name.includes(':rock')) m.visible = v; };
    window.__frames = (n) => new Promise((res) => { const ts = []; let last = performance.now(); const f = () => { const now = performance.now(); ts.push(now - last); last = now; if (ts.length < n) requestAnimationFrame(f); else { ts.sort((a, b) => a - b); res(+ts[n >> 1].toFixed(1)); } }; requestAnimationFrame(f); });
    const pick = (v, x, z) => g.forest.placements.filter((p) => p.variant.startsWith(v)).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0];
    const bank = pick('rockMedium', -20, 60); const slope = g.forest.placements.find((p) => p.variant === 'rockLarge' && !p.gate);
    window.__bank = bank; window.__slope = slope;
    // A camera spot 12 m from a rock on its lowest side, so a hillside never swallows the view.
    window.__side = (p) => { let best = null; for (let a = 0; a < 16; a += 1) { const x = p.x + Math.cos(a / 16 * 6.283) * 12, z = p.z + Math.sin(a / 16 * 6.283) * 12, h = g.field.heightAt(x, z); if (!best || h < best.h) best = { x, z, h }; }
      g.fly.lookFrom(new V(best.x, Math.max(best.h, p.y) + 3.5, best.z), new V(p.x, p.y + 1.2, p.z)); };
    const rocks = g.forest.placements.filter((p) => p.variant.startsWith('rock'));
    return { counts: g.forest.counts, rocks: rocks.length, gate: rocks.filter((p) => p.gate).length, meshes: g.forest.meshes, programs: g.gfx.renderer._pipelines.programs.vertex.size }; })()`, 60000);
  const views = {
    bank: 'window.__at(__bank.x + 7, 2.5, __bank.z + 6, __bank.x, 0.5, __bank.z)',
    slope: 'window.__side(__slope)',
    gate: 'window.__at(64 + 9, 3, -4 + 9, 64, 1.2, -4)',
    meadow: 'window.__at(150, 2.2, 110, 130, 0.5, 80)',
  };
  const out = { info };
  for (const [k, code] of Object.entries(views)) {
    await page.eval(code, 60000); await sleep(2500);
    await page.shot(`${OUT}/d4-${k}.png`, CLIP);
    const on = [], off = [];
    for (let i = 0; i < 2; i += 1) {
      await page.eval('window.__rocks(true)'); await sleep(300); on.push(await page.eval('window.__frames(60)', 60000));
      await page.eval('window.__rocks(false)'); await sleep(300); off.push(await page.eval('window.__frames(60)', 60000));
    }
    await page.eval('window.__rocks(true)');
    out[k] = { on, off };
  }
  out.errors = page.console.filter((l) => /error/i.test(l)).slice(0, 5);
  return out;
}
