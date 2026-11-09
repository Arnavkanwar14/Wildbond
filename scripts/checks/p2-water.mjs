// POLISH2 item 7: walking straight across Silverrun. He slows in the shallows, swims in the deep
// middle with his head above the surface, splashes and leaves ripples; the companion floats
// instead of walking on the bed; no shader is built on the way.
//   node scripts/browser.mjs scripts/checks/p2-water.mjs
const OUT = process.env.WILDBOND_OUT || 'C:/Users/Arnav/AppData/Local/Temp/claude/audit';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLIP = { x: 0, y: 0, width: 1600, height: 755, scale: 0.5 };
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(1); g.debug?.toggle?.(false);
    g.sky.hour = 11; g.weatherSystem.force('clear', true); g.sky.refreshEnvironment(); })()`);
  await page.waitFor('window.wildbond.party.length > 0', 60000);
  await sleep(2000);
  const programs = () => page.eval('[window.wildbond.gfx.renderer._pipelines.programs.vertex.size, window.wildbond.gfx.renderer._pipelines.programs.fragment.size]');
  const before = await programs();
  const cross = await page.eval(`(() => { const g = window.wildbond; const r = g.field.cfg.river.points; const a = r[5], b = r[6];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]); const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2; const nx = -(b[1] - a[1]) / len, nz = (b[0] - a[0]) / len;
    return { from: [mx - nx * 16, mz - nz * 16], to: [mx + nx * 16, mz + nz * 16] }; })()`);
  await page.eval(`(() => { const g = window.wildbond; const [x, z] = ${JSON.stringify(cross.from)}, [tx, tz] = ${JSON.stringify(cross.to)};
    g.player.placeAt(new g.THREE.Vector3(x, g.field.heightAt(x, z), z), Math.atan2(tx - x, tz - z));
    g.player.cam.yaw = Math.atan2(x - tx, z - tz); g.player.cam.initialised = false; g.player.splashes = 0;
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' })); })()`);
  const samples = [];
  for (let i = 0; i < 40; i += 1) {
    await sleep(300);
    samples.push(await page.eval(`(() => { const g = window.wildbond; const p = g.player; const v = p.velocity;
      const head = p.rig.bones.get('head'); const hp = new g.THREE.Vector3(); head.getWorldPosition(hp);
      const c = g.companion; const cd = c.wade(c.position.x, c.position.z);
      const cGround = g.field.heightAt(c.position.x, c.position.z);
      return { depth: +p.depth.toFixed(2), speed: +Math.hypot(v.x, v.z).toFixed(2), swim: p.swimming,
        headAbove: Number.isFinite(p.surface) ? +(hp.y - p.surface).toFixed(2) : null, compDepth: +cd.toFixed(2), compLift: +(c.position.y - cGround).toFixed(2) }; })()`));
    if (i === 14) await page.shot(`${OUT}/p2-water-swim.png`, CLIP);
    if (i === 6) await page.shot(`${OUT}/p2-water-wade.png`, CLIP);
  }
  await page.eval(`window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW' }))`);
  const splashes = await page.eval('window.wildbond.player.splashes');
  const after = await programs();
  const walk = 3.6;
  const shallow = samples.filter((s) => s.depth > 0.5 && !s.swim);
  const deep = samples.filter((s) => s.swim);
  const compDeep = samples.filter((s) => s.compDepth > 1.2);
  const pass = shallow.length > 0 && shallow.every((s) => s.speed < walk - 0.3)
    && deep.length > 0 && deep.every((s) => s.headAbove > 0.05 && s.speed <= 1.8)
    && compDeep.every((s) => s.compLift > 0.3)
    && splashes > 0 && before.join() === after.join();
  return { pass, splashes, programs: { before, after }, shallow: shallow.length, deep: deep.length, compDeep: compDeep.length, samples,
    shots: [`${OUT}/p2-water-wade.png`, `${OUT}/p2-water-swim.png`], errors: page.console.filter((l) => /error/i.test(l)).slice(0, 5) };
}
