// Deterministic hitch timing with the loop stopped: environment refreshes, and adding a newly
// built creature of an already-seen species (a wild spawn), first vs second render.
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.loop', 120000);
  await new Promise((r) => setTimeout(r, 4000));
  return page.eval(`(async () => {
    const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2); g.loop.stop();
    const dev = g.gfx.renderer.backend.device;
    const frame = async () => { const t = performance.now(); g.gfx.render(); await dev.queue.onSubmittedWorkDone(); return Math.round(performance.now() - t); };
    for (let i = 0; i < 5; i += 1) await frame();
    const out = { base: [await frame(), await frame(), await frame()] };
    out.env = [];
    for (let i = 0; i < 3; i += 1) { g.sky.refreshEnvironment(); out.env.push([await frame(), await frame()]); }
    const { buildCreature } = await import('/src/art/creatures.js');
    out.spawn = {};
    for (const id of ['thistlewisp', 'bramblehog', 'emberfly', 'thistlewisp']) {
      const t = performance.now(); const c = buildCreature(id); const build = Math.round(performance.now() - t);
      c.group.position.copy(g.player.position).add(new g.THREE.Vector3(2, 0, 2)); g.gfx.scene.add(c.group);
      out.spawn[id + (out.spawn[id] ? '2' : '')] = { build, first: await frame(), second: await frame() };
    }
    return out;
  })()`, 120000);
}
