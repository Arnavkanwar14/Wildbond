// D2 look-only: screenshots of an oak close-up, Mossglen, a pine stand, a bush, and the vista.
// No timing, so it is usable while the GPU is throttled (use d2-trees.mjs for frame A/B).
const OUT = process.env.WILDBOND_OUT || 'C:/Users/bifro/AppData/Local/Temp/claude/C--Users-bifro-OneDrive-Desktop-LegionFanController/1a539463-1f73-42e8-90d2-e767f8806d81/scratchpad';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLIP = { x: 0, y: 0, width: 1600, height: 755, scale: 0.5 };
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2); g.flying = true; g.debug.toggle(false); g.sky.hour = 12; g.sky.refreshEnvironment();
    const V = g.THREE.Vector3;
    window.__at = (fx, fy, fz, tx, ty, tz) => { g.fly.lookFrom(new V(fx, g.field.heightAt(fx, fz) + fy, fz), new V(tx, g.field.heightAt(tx, tz) + ty, tz)); g.gfx.grade.snap(g.field.zoneAt(fx, fz)?.id ?? null); };
    const near = (v, x, z) => g.forest.placements.filter((p) => p.variant === v).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0];
    window.__pine = near('pine', 0, 0); window.__bush = near('bush', 142, 92); })()`, 60000);
  const views = {
    mossglen: 'window.__at(-141, 2.1, 77, -150, 1.2, 66)',
    pines: 'window.__at(__pine.x + 16, 3, __pine.z + 11, __pine.x, 7, __pine.z)',
    bush: 'window.__at(__bush.x + 6, 2.2, __bush.z + 5, __bush.x, 0.5, __bush.z)',
    vista: 'window.__at(40, 9, 190, 10, 3, 120)',
  };
  for (const [k, code] of Object.entries(views)) {
    await page.eval(code, 60000); await sleep(4000);
    await page.shot(`${OUT}/d2-${k}.png`, CLIP);
  }
  return { ok: true };
}
