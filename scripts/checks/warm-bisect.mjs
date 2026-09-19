// Is a species warmed during play free to spawn later? And one warmed at boot?
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 240000);
  return page.eval(`(async () => {
    const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2);
    await new Promise((r) => setTimeout(r, 2000));
    const T = g.THREE; const dev = g.gfx.renderer.backend.device;
    let builds = 0; const proto = T.WGSLNodeBuilder.prototype; const orig = proto.build; proto.build = function (...a) { builds += 1; return orig.apply(this, a); };
    const { buildCreature } = await import('/src/art/creatures.js');
    const add = async (id, frames = 1) => { const c = buildCreature(id); c.group.position.copy(g.player.position).add(new T.Vector3(2, 0, 2)); g.gfx.scene.add(c.group); builds = 0; for (let i = 0; i < frames; i += 1) { g.gfx.render(); await dev.queue.onSubmittedWorkDone(); } const b = builds; g.gfx.scene.remove(c.group); return b; };
    const out = {};
    g.loop.stop();
    out.bramblehogHand = await add('bramblehog');
    out.thistlewispHand = await add('thistlewisp');
    g.wild.enabled = false;
    const far = g.player.position.clone().add(new T.Vector3(40, 0, 10));
    builds = 0; const w = g.wild.spawnAt('pebblehorn', 7, far); g.wild.update(1 / 60, g.player); g.gfx.render(); await dev.queue.onSubmittedWorkDone(); out.pebblehornWildFar = builds;
    builds = 0; const w2 = g.wild.spawnAt('rillfin', 5, g.player.position.clone().add(new T.Vector3(3, 0, 3))); g.wild.update(1 / 60, g.player); g.gfx.render(); await dev.queue.onSubmittedWorkDone(); out.rillfinWildNear = builds;
    proto.build = orig;
    return out;
  })()`, 120000);
}
