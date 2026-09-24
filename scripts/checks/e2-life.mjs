// E2 ambient life: Emberwick chimney smoke (day), Sunmeadow butterflies close up, Mossglen
// fireflies at night, birds against the sky; no new pipelines after boot.
const OUT = process.env.WILDBOND_OUT || 'C:/Users/bifro/AppData/Local/Temp/claude/audit';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLIP = { x: 0, y: 0, width: 1600, height: 755, scale: 0.5 };
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  const p0 = await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2); g.debug.toggle(false); g.flying = true;
    const V = g.THREE.Vector3;
    window.__at = (fx, fy, fz, tx, ty, tz, h) => { g.sky.hour = h; g.sky.refreshEnvironment(); g.fly.lookFrom(new V(fx, g.field.heightAt(fx, fz) + fy, fz), new V(tx, g.field.heightAt(tx, tz) + ty, tz)); g.gfx.grade.snap(g.field.zoneAt(fx, fz)?.id ?? null); };
    const hs = (n) => { const a = g.life.group.getObjectByName(n).geometry.attributes.home.array; return { x: a[0], z: a[2] }; }; window.__sw = hs('butterflies'); window.__ff = hs('fireflies'); return g.gfx.renderer._pipelines.programs.vertex.size; })()`, 60000);
  const shots = {
    smoke: 'window.__at(-10, 4, 110, 20, 10, 150, 10)',
    butterflies: 'window.__at(__sw.x + 3.5, 1.7, __sw.z + 3, __sw.x, 1.2, __sw.z, 11)',
    birds: 'window.__at(120, 2, 110, 140, 20, 90, 11)',
    fireflies: 'window.__at(__ff.x + 7, 1.6, __ff.z + 6, __ff.x, 1, __ff.z, 22.5)',
  };
  for (const [k, code] of Object.entries(shots)) { await page.eval(code); await sleep(2500); await page.shot(`${OUT}/e2-${k}.png`, CLIP); }
  return { newPrograms: (await page.eval('window.wildbond.gfx.renderer._pipelines.programs.vertex.size')) - p0, errors: page.console.filter((l) => /error/i.test(l)).slice(0, 5) };
}
