// Waits for the boot warm-up to finish, then times a spawn of each of three species.
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 240000);
  const timings = await page.eval('window.wildbond.timings');
  const spawn = await page.eval(`(async () => {
    const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2); g.loop.stop();
    const dev = g.gfx.renderer.backend.device; const T = g.THREE;
    const frame = async () => { const t = performance.now(); g.gfx.render(); await dev.queue.onSubmittedWorkDone(); return Math.round(performance.now() - t); };
    for (let i = 0; i < 5; i += 1) await frame();
    const out = { base: [await frame(), await frame()] };
    const { buildCreature } = await import('/src/art/creatures.js');
    for (const id of ['thistlewisp', 'emberfly', 'cragmaw', 'hollowmoth']) {
      const c = buildCreature(id); c.group.position.copy(g.player.position).add(new T.Vector3(2, 0, 2)); g.gfx.scene.add(c.group);
      out[id] = [await frame(), await frame()];
    }
    return out;
  })()`, 120000);
  return { warmMs: timings.warm, total: timings.total, spawn };
}
