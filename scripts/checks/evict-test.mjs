// Does removing a creature from the scene evict its cached shader builds?
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.loop', 120000);
  await new Promise((r) => setTimeout(r, 6000));
  return page.eval(`(async () => {
    const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2); g.loop.stop();
    const T = g.THREE; const dev = g.gfx.renderer.backend.device;
    const frame = async () => { g.gfx.render(); await dev.queue.onSubmittedWorkDone(); };
    for (let i = 0; i < 4; i += 1) await frame();
    const { buildCreature } = await import('/src/art/creatures.js');
    let builds = 0; const proto = T.WGSLNodeBuilder.prototype; const orig = proto.build; proto.build = function (...a) { builds += 1; return orig.apply(this, a); };
    const at = g.player.position.clone().add(new T.Vector3(2, 0, 2));
    const add = async (id) => { const c = buildCreature(id); c.group.position.copy(at); g.gfx.scene.add(c.group); builds = 0; await frame(); return [c, builds]; };
    const out = {};
    const [a, ba] = await add('pebblehorn'); out.firstAdd = ba;
    g.gfx.scene.remove(a.group); await frame();
    const [b, bb] = await add('pebblehorn'); out.readdNextFrame = bb;
    g.gfx.scene.remove(b.group); for (let i = 0; i < 30; i += 1) await frame();
    const [c, bc] = await add('pebblehorn'); out.readdAfter30Frames = bc;
    g.gfx.scene.remove(c.group);
    const nm = g.gfx.renderer._nodes; out.cacheSize = nm.nodeBuilderCache ? nm.nodeBuilderCache.size : 'n/a';
    proto.build = orig;
    return out;
  })()`, 120000);
}
