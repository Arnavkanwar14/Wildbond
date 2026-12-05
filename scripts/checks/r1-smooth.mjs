// UPGRADE-PLAN R1: the companion and wild creatures are drawn between their last two sim-step poses.
// While the apprentice walks (W held) the companion follows; the check drives the loop by hand like a 144 Hz screen
// (60 Hz steps, a render every 1/144 s) and records how far its
// group moved and the frame's wall time. Without interpolation a frame that runs 0 sim steps shows no
// movement and one that runs 2 shows double: the per-frame speed is ragged. A/B in one session with
// smoothClock.enabled. Pass: interpolated speed is steadier (lower spread), programs unchanged.
//   node scripts/browser.mjs scripts/checks/r1-smooth.mjs
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.waitFor('window.wildbond.prologue.active', 60000).catch(() => {});
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(0); g.sky.hour = 11; g.weatherSystem.force('clear', true); g.wild.enabled = false; })()`);
  await page.waitFor('window.wildbond.party.length > 0', 60000);
  await sleep(2500);
  const programs = () => page.eval(`(() => { const p = window.wildbond.gfx.renderer._pipelines?.programs; return p ? { v: p.vertex.size, f: p.fragment.size } : null; })()`);
  const p0 = await programs();
  // Drives the loop by hand as a 144 Hz screen would: 60 Hz sim steps, a render every 1/144 s.
  const run = (enabled) => page.eval(`(async () => { const g = window.wildbond; const L = g.loop; g.smoothClock.enabled = ${enabled};
    const x = 40, z = 40; g.player.placeAt(new g.THREE.Vector3(x, g.field.heightAt(x, z), z), 0); g.player.cam.initialised = false;
    await new Promise((r) => setTimeout(r, 800));
    L.stop(); await new Promise((r) => setTimeout(r, 50));
    g.input.press('KeyW');
    const grp = () => g.companion.built.group.position; const v = []; const dt = 1 / 144; let acc = 0; let last = null;
    for (let i = 0; i < 288; i += 1) {
      acc += dt;
      while (acc >= L.step) { L.update(L.step, L.time); L.time += L.step; acc -= L.step; }
      L.render(acc / L.step, dt);
      const p = grp().clone();
      if (last && i > 144) v.push(Math.hypot(p.x - last.x, p.z - last.z) * 144);
      last = p;
    }
    g.input.release('KeyW'); L.start();
    const mean = v.reduce((a, b) => a + b, 0) / v.length;
    const sd = Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / v.length);
    return { frames: v.length, speed: +mean.toFixed(2), spread: +(sd / mean).toFixed(3), stillFrames: v.filter((s) => s < mean * 0.2).length }; })()`);
  const off1 = await run(false), on1 = await run(true), off2 = await run(false), on2 = await run(true);
  await page.eval('window.wildbond.smoothClock.enabled = true');
  const p1 = await programs();
  const pass = on1.spread < off1.spread && on2.spread < off2.spread && on1.speed > 1 && JSON.stringify(p0) === JSON.stringify(p1);
  return { pass, off1, on1, off2, on2, programs: p1 };
}
