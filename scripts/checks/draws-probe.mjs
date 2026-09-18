// Where do the draw calls come from? Bench at the vista, then with groups hidden one at a time.
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.loop', 120000);
  return page.eval(`(async () => {
    const g = window.wildbond; g.loop.stop(); if (g.prologue.active) g.prologue.choose(2);
    const V = g.THREE.Vector3; g.flying = true;
    g.fly.lookFrom(new V(40, g.field.heightAt(40, 190) + 9, 190), new V(10, g.field.heightAt(10, 120) + 3, 120));
    g.sky.hour = 10; g.sky.update(g.gfx.camera.position); g.sky.refreshEnvironment();
    await g.bench(5);
    const out = { warm: g.timings.warm, all: await g.bench(20) };
    for (const name of ['forest', 'grass', 'emberwick', 'terrain']) {
      const o = g.gfx.scene.getObjectByName(name); o.visible = false; out[name + 'Off'] = await g.bench(20); o.visible = true;
    }
    g.sky.light.castShadow = false; out.shadowOff = await g.bench(20); g.sky.light.castShadow = true;
    return out;
  })()`, 240000);
}
