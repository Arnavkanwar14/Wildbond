// Did the boot warm-up prime every species? Counts node builds when each species is first added.
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.loop', 120000);
  await new Promise((r) => setTimeout(r, 8000));
  return page.eval(`(async () => {
    const g = window.wildbond; const warmMs = g.timings.warm; if (g.prologue.active) g.prologue.choose(2); g.loop.stop();
    const T = g.THREE; const dev = g.gfx.renderer.backend.device;
    const frame = async () => { g.gfx.render(); await dev.queue.onSubmittedWorkDone(); };
    for (let i = 0; i < 4; i += 1) await frame();
    const { buildCreature, SPECIES_IDS } = await import('/src/art/creatures.js');
    let builds = 0; const proto = T.WGSLNodeBuilder.prototype; const orig = proto.build; proto.build = function (...a) { builds += 1; return orig.apply(this, a); };
    const out = {};
    for (const id of SPECIES_IDS) { const c = buildCreature(id); c.group.position.copy(g.player.position).add(new T.Vector3(2, 0, 2)); g.gfx.scene.add(c.group); builds = 0; await frame(); out[id] = builds; g.gfx.scene.remove(c.group); }
    proto.build = orig;
    return { warmMs, builds: out };
  })()`, 180000);
}
