// Same pooled creature drawn twice, 4 s of play apart: what differs in its render object?
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 240000);
  return page.eval(`(async () => {
    const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2);
    const T = g.THREE; const dev = g.gfx.renderer.backend.device; const objs = g.gfx.renderer._objects;
    const rec = []; const orig = objs.createRenderObject.bind(objs);
    objs.createRenderObject = (...a) => { const ro = orig(...a); if (ro.object.userData.probe && ro.material.type === 'MeshPhysicalNodeMaterial') rec.push({ ctx: ro.context.id, lights: ro.lightsNode.id, lightsKey: ro.lightsNode.getCacheKey(true), mat: ro.getMaterialCacheKey(), dyn: ro.getDynamicCacheKey(), pass: a[10], cam: ro.camera.id }); return ro; };
    const { takeCreature, releaseCreature } = await import('/src/art/creatures.js');
    const show = async () => { const c = takeCreature('cragmaw'); c.group.traverse((o) => { o.userData.probe = true; }); c.group.position.copy(g.player.position).add(new T.Vector3(2, 0, 2)); g.gfx.scene.add(c.group); g.gfx.render(); await dev.queue.onSubmittedWorkDone(); releaseCreature(c); };
    await show(); const a = rec.splice(0);
    await new Promise((r) => setTimeout(r, 4000));
    await show(); const b = rec.splice(0);
    const lights = []; g.gfx.scene.traverse((o) => { if (o.isLight) lights.push(o.id + ':' + o.type); });
    return { warm: (window.__warmRO || []).slice(0, 3), warmCount: (window.__warmRO || []).length, first: a.map((x) => ({ ctx: x.ctx, lights: x.lights, cam: x.cam })), second: b.length };
  })()`, 120000);
}
