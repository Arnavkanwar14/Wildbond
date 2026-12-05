// Before/after shots of every forged creature for the gltfpack step (UPGRADE-PLAN step 5): one boot,
// each creature alone on the Emberwick green, a three-quarter view and a face close-up.
// Run once with the original PNG models in public/models/forged (TAG=before), once packed (TAG=after).
//   TAG=after node scripts/browser.mjs scripts/checks/pack-compare.mjs
const OUT = process.env.REVIEW_OUT || 'C:/dev/Wildbond/review/pack';
const TAG = process.env.TAG || 'after';
const IDS = (process.env.WILDBOND_IDS || 'cinderlet tuskit zephling embercoil scaldrin boulderhide mosstusk galefang duskmaw salamagnus thermarch airadon zaratusk zenithowl lunavore').split(' ');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLIP = { x: 400, y: 80, width: 800, height: 600, scale: 0.5 };
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.eval(`(async () => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2); g.debug.toggle(false); g.flying = true; g.sky.hour = 10.5; g.sky.refreshEnvironment(); g.weatherSystem.force('clear', true);
    g.wild.enabled = false; for (const c of [...g.wild.creatures]) g.wild.remove?.(c); if (g.companion.built) g.companion.built.group.visible = false;
    for (const n of g.villagers.list) n.built.group.visible = false;
    document.querySelectorAll('#ui > *').forEach((e) => { e.style.visibility = 'hidden'; });
    window.__cr = await import('/src/art/creatures.js');
    await window.__cr.preloadModels(g.gfx.renderer);
    const x = 36, z = 176; g.player.placeAt(new g.THREE.Vector3(x + 30, g.field.heightAt(x + 30, z), z)); g.grass.setClearing(x, z, 3.5, 0.04); })()`, 120000);
  const out = {};
  for (const id of IDS) {
    out[id] = await page.eval(`(() => { const g = window.wildbond, V = g.THREE.Vector3, x = 36, z = 176;
      if (window.__c) { g.gfx.scene.remove(window.__c.group); }
      const c = window.__cr.takeCreature('${id}'); window.__c = c;
      c.group.position.set(x, g.field.heightAt(x, z), z); c.group.rotation.y = 0; c.secondary(0, 0); g.gfx.scene.add(c.group); c.group.updateMatrixWorld(true);
      const r = window.__cr.creatureExtent(c); const base = c.group.position.clone();
      const head = c.group.getObjectByName('head'); const hp = head ? head.getWorldPosition(new V()) : base.clone().add(new V(0, r * 0.6, r * 0.3));
      const mid = base.clone().add(new V(0, Math.max(r * 0.4, hp.y - base.y - r * 0.3), 0));
      window.__views = { three: () => g.fly.lookFrom(mid.clone().add(new V(r * 1.3, r * 0.55, r * 1.6)), mid), face: () => g.fly.lookFrom(hp.clone().add(new V(r * 0.12, r * 0.04, r * 0.75)), hp) };
      return { forged: !!c.forged || !!c.built?.forged, extent: +r.toFixed(2) }; })()`);
    for (const v of ['three', 'face']) { await page.eval(`window.__views.${v}()`); await sleep(1000); await page.shot(`${OUT}/${id}-${TAG}-${v}.png`, CLIP); }
  }
  return out;
}
