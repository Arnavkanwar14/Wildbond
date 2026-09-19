// Which part of a creature's render cache key changes while the game runs?
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 240000);
  return page.eval(`(async () => {
    const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2);
    const T = g.THREE; const nm = g.gfx.renderer._nodes; const dev = g.gfx.renderer.backend.device;
    const seen = [];
    const orig = nm.getForRenderCacheKey.bind(nm);
    nm.getForRenderCacheKey = (ro) => { if (ro.object.userData.probe) seen.push({ t: ro.material.type, sh: Boolean(ro.material.isShadowPassMaterial), mat: ro.getMaterialCacheKey(), dyn: ro.getDynamicCacheKey(), ctx: ro.context.id, key: ro.initialCacheKey }); return orig(ro); };
    const { buildCreature } = await import('/src/art/creatures.js');
    const add = async () => { const c = buildCreature('glowcap'); c.group.traverse((o) => { o.userData.probe = true; }); c.group.position.copy(g.player.position).add(new T.Vector3(2, 0, 2)); g.gfx.scene.add(c.group); g.gfx.render(); await dev.queue.onSubmittedWorkDone(); g.gfx.scene.remove(c.group); };
    g.loop.stop(); await add(); const a = seen.splice(0);
    g.loop.start(); await new Promise((r) => setTimeout(r, 3000)); g.loop.stop();
    await add(); const b = seen.splice(0);
    const lights = []; g.gfx.scene.traverse((o) => { if (o.isLight) lights.push(o.type + ':' + o.id + (o.visible ? '' : ':hidden') + ':' + (o.intensity > 0 ? 'on' : 'off')); });
    return { nm: Object.keys(nm).slice(0, 12), before: a.slice(0, 4), after: b.slice(0, 4), nBefore: a.length, nAfter: b.length, lights };
  })()`, 120000);
}
