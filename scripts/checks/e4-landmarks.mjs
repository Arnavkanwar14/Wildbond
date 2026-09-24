// E4 landmarks: the shrine at 17.4, the Mossglen ruins, a Cinder Steps brazier, the Bramble Gate
// and the broken Gust Bridge; pipelines added after boot must be 0.
const OUT = process.env.WILDBOND_OUT || 'C:/Users/bifro/AppData/Local/Temp/claude/audit';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLIP = { x: 0, y: 0, width: 1600, height: 755, scale: 0.5 };
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  const p0 = await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2); g.debug.toggle(false); g.flying = true;
    const V = g.THREE.Vector3;
    window.__at = (fx, fy, fz, tx, ty, tz, h) => { g.sky.hour = h; g.sky.refreshEnvironment(); g.fly.lookFrom(new V(fx, g.field.heightAt(fx, fz) + fy, fz), new V(tx, g.field.heightAt(tx, tz) + ty, tz)); g.gfx.grade.snap(g.field.zoneAt(tx, tz)?.id ?? null); };
    return g.gfx.renderer._pipelines.programs.vertex.size; })()`, 60000);
  const shots = {
    shrine: 'window.__at(116, 5, -168, 116, 4, -192, 17.4)',
    ruins: 'window.__at(-116, 3, 56, -128, 3, 44, 11)',
    brazier: '(() => { const g = window.wildbond; const V = g.THREE.Vector3; g.sky.hour = 19.5; g.sky.refreshEnvironment(); const f = g.landmarks.group.children.find((o) => o.name === `fire`); const p = f.position; g.fly.lookFrom(new V(p.x + 4, p.y + 1.2, p.z + 3), p.clone()); })()',
    brambles: 'window.__at(-58, 4, 50, -70, 1, 60, 11)',
    bridge: '(() => { const g = window.wildbond; const V = g.THREE.Vector3; g.sky.hour = 13; g.sky.refreshEnvironment(); g.fly.lookFrom(new V(126, 33, -149), new V(116, 27, -141)); })()',
  };
  for (const [k, code] of Object.entries(shots)) { await page.eval(code); await sleep(2500); await page.shot(`${OUT}/e4-${k}.png`, CLIP); }
  return { newPrograms: (await page.eval('window.wildbond.gfx.renderer._pipelines.programs.vertex.size')) - p0, landmarksMs: await page.eval('window.wildbond.timings.landmarks'), errors: page.console.filter((l) => /error/i.test(l)).slice(0, 5) };
}
