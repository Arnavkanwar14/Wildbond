// Steady per-creature render cost, CPU vs GPU, with N creatures added and parts toggled.
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.loop', 120000);
  await new Promise((r) => setTimeout(r, 6000));
  return page.eval(`(async () => {
    const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2); g.loop.stop();
    const dev = g.gfx.renderer.backend.device;
    const measure = async () => { for (let i = 0; i < 3; i += 1) { g.gfx.render(); await dev.queue.onSubmittedWorkDone(); }
      let cpu = 0, all = 0; for (let i = 0; i < 12; i += 1) { const t = performance.now(); g.gfx.render(); cpu += performance.now() - t; await dev.queue.onSubmittedWorkDone(); all += performance.now() - t; }
      return { cpu: +(cpu / 12).toFixed(1), all: +(all / 12).toFixed(1) }; };
    const out = { none: await measure() };
    const { buildCreature } = await import('/src/art/creatures.js');
    const cs = []; for (let i = 0; i < 6; i += 1) { const c = buildCreature('zephling'); c.group.position.copy(g.player.position).add(new g.THREE.Vector3(i - 3, 0, 3)); g.gfx.scene.add(c.group); cs.push(c); }
    out.six = await measure();
    const count = { meshes: 0, skinned: 0, hulls: 0 }; cs[0].group.traverse((o) => { if (o.isMesh) count.meshes += 1; if (o.isSkinnedMesh) count.skinned += 1; if (o.userData.outline) count.hulls += 1; });
    out.perCreature = count;
    for (const c of cs) c.group.traverse((o) => { if (o.userData.outline) o.visible = false; }); out.noHulls = await measure();
    for (const c of cs) c.group.traverse((o) => { if (o.isMesh) o.castShadow = false; }); out.noHullsNoShadow = await measure();
    for (const c of cs) c.group.traverse((o) => { if (o.isMesh && !o.isSkinnedMesh) o.visible = false; }); out.noFace = await measure();
    return out;
  })()`, 120000);
}
