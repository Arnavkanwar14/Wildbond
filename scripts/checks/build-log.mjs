// Logs every NodeBuilder.build in the first frame after a warmed species is added.
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.loop', 120000);
  await new Promise((r) => setTimeout(r, 6000));
  return page.eval(`(async () => {
    const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2); g.loop.stop();
    const T = g.THREE; const dev = g.gfx.renderer.backend.device;
    for (let i = 0; i < 4; i += 1) { g.gfx.render(); await dev.queue.onSubmittedWorkDone(); }
    const { buildCreature } = await import('/src/art/creatures.js');
    const log = [];
    const proto = T.WGSLNodeBuilder.prototype; const orig = proto.build;
    proto.build = function (...a) { const t = performance.now(); const r = orig.apply(this, a); const o = this.object; const m = this.material;
      log.push({ ms: Math.round(performance.now() - t), obj: o ? (o.type + (o.userData && o.userData.outline ? ':hull' : '') + ':' + (o.parent ? o.parent.type : '-')) : null, mat: m ? m.type : null, shadow: Boolean(m && m.isShadowPassMaterial) }); return r; };
    const c = buildCreature('bramblehog'); c.group.position.copy(g.player.position).add(new T.Vector3(2, 0, 2)); g.gfx.scene.add(c.group);
    g.gfx.render(); await dev.queue.onSubmittedWorkDone();
    const first = log.splice(0);
    const c2 = buildCreature('bramblehog'); c2.group.position.copy(g.player.position).add(new T.Vector3(-2, 0, 2)); g.gfx.scene.add(c2.group);
    g.gfx.render(); await dev.queue.onSubmittedWorkDone();
    proto.build = orig;
    return { firstCount: first.length, firstMs: first.reduce((s, e) => s + e.ms, 0), first: first.slice(0, 30), secondCount: log.length, second: log.slice(0, 12) };
  })()`, 120000);
}
