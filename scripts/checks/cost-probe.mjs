// Frame cost attribution at the vista: toggles each new sky piece and AO sample count.
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.loop', 120000);
  return page.eval(`(async () => {
    const g = window.wildbond; g.loop.stop(); if (g.prologue.active) g.prologue.choose(2);
    const V = g.THREE.Vector3; g.flying = true;
    g.fly.lookFrom(new V(40, g.field.heightAt(40, 190) + 9, 190), new V(10, g.field.heightAt(10, 120) + 3, 120));
    g.sky.hour = 10; g.sky.update(g.gfx.camera.position); g.sky.refreshEnvironment();
    await g.bench(5);
    const run = async (label, fn, undo) => { fn(); await g.bench(3); const b = await g.bench(24); undo(); return [label, b.frameMedianMs, b.frameP95Ms, b.drawCalls]; };
    const s = g.sky; const ao = g.gfx.aoPass; const out = [];
    out.push(await run('all', () => {}, () => {}));
    out.push(await run('twilightOff', () => { s.twilight.visible = false; }, () => { s.twilight.visible = true; }));
    out.push(await run('starsMoonOff', () => { s.stars.visible = false; s.moon.visible = false; }, () => { s.stars.visible = true; s.moon.visible = true; }));
    out.push(await run('ao1sample', () => { ao.samples.value = 1; }, () => { ao.samples.value = 12; }));
    out.push(await run('grassHalf', () => { g.grass.mesh.geometry.instanceCount = Math.floor(g.grass.blades / 2); }, () => { g.grass.mesh.geometry.instanceCount = g.grass.blades; }));
    out.push(await run('forestLeavesOff', () => { g.forest.group.children.forEach((m, i) => { if (i % 2) m.visible = false; }); }, () => { g.forest.group.children.forEach((m) => { m.visible = true; }); }));
    out.push(await run('forestBarkOff', () => { g.forest.group.children.forEach((m, i) => { if (!(i % 2)) m.visible = false; }); }, () => { g.forest.group.children.forEach((m) => { m.visible = true; }); }));
    return { px: [g.gfx.renderer.domElement.width, g.gfx.renderer.domElement.height], out };
  })()`, 300000);
}
