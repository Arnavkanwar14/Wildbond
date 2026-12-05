// Human review: one species alone on the Emberwick green, shot four ways, then stitched into one
// sheet (scripts/sheet.py). WILDBOND_IDS=zephling TAG=before node scripts/browser.mjs this
//   face  - straight at the head, close (the battle cut-in distance)
//   three - three-quarter view that fits the body (the 4 m gameplay read)
//   side  - side profile (proportions)
//   sil   - side profile as a black silhouette (shape language)
const OUT = process.env.REVIEW_OUT || 'C:/dev/Wildbond/review';
const ID = process.env.WILDBOND_IDS || 'zephling';
const TAG = process.env.TAG || 'now';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLIP = { x: 300, y: 40, width: 1000, height: 680, scale: 0.8 };
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.eval(`(async () => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2); g.debug.toggle(false); g.flying = true; g.sky.hour = 10.5; g.sky.refreshEnvironment(); g.weatherSystem.force('clear', true);
    g.wild.enabled = false; for (const c of [...g.wild.creatures]) g.wild.remove?.(c); if (g.companion.built) g.companion.built.group.visible = false;
    for (const n of g.villagers.list) n.built.group.visible = false;
    document.querySelectorAll('#ui > *').forEach((e) => { e.style.visibility = 'hidden'; });
    const { takeCreature, creatureExtent, preloadModels } = await import('/src/art/creatures.js');
    await preloadModels(g.gfx.renderer);   // this import can be its own module instance; give it the models too
    const V = g.THREE.Vector3; const x = 36, z = 176;
    const c = takeCreature('${ID}'); window.__c = c;
    c.group.position.set(x, g.field.heightAt(x, z), z); c.group.rotation.y = 0; c.secondary(0, 0); g.gfx.scene.add(c.group);
    g.player.placeAt(new V(x + 30, g.field.heightAt(x + 30, z), z));
    g.grass.setClearing(x, z, 3.5, 0.04);
    const r = creatureExtent(c); const base = c.group.position.clone();
    c.group.updateMatrixWorld(true);
    const head = c.group.getObjectByName('head'); const hp = head ? head.getWorldPosition(new V()) : base.clone().add(new V(0, r * 0.6, r * 0.3));
    window.__views = {
      face: () => g.fly.lookFrom(hp.clone().add(new V(r * 0.12, r * 0.04, r * 0.75)), hp),
      three: () => { const mid = base.clone().add(new V(0, Math.max(r * 0.4, hp.y - base.y - r * 0.3), 0)); g.fly.lookFrom(mid.clone().add(new V(r * 1.3, r * 0.55, r * 1.6)), mid); },
      side: () => { const mid = base.clone().add(new V(0, Math.max(r * 0.4, hp.y - base.y - r * 0.3), 0)); g.fly.lookFrom(mid.clone().add(new V(r * 2.2, r * 0.1, 0)), mid); },
    };
    window.__sil = (on) => { c.group.traverse((o) => { if (!o.isMesh) return; if (on) { o.userData.m = o.material; o.material = window.__black ??= new g.THREE.MeshBasicNodeMaterial({ color: '#000' }); } else if (o.userData.m) o.material = o.userData.m; }); };
    return r; })()`, 60000);
  const out = { id: ID };
  for (const v of ['face', 'three', 'side']) {
    await page.eval(`window.__views.${v}()`); await sleep(1200);
    await page.shot(`${OUT}/${ID}-${TAG}-${v}.png`, CLIP);
  }
  await page.eval(`window.__sil(true)`); await sleep(800);
  await page.shot(`${OUT}/${ID}-${TAG}-sil.png`, CLIP);
  // A fifth shot for measuring, not for people: flat magenta with fog and tone mapping off, so
  // scripts/finals-check.py can key the outline exactly. The black silhouette fogs to the same
  // deep blue as distant trees and blue-coated villagers, which leaked into the outline.
  await page.eval(`window.wildbond.gfx.scene.traverse((o) => { if (o.isMesh && o.material === window.__black) o.material = window.__key ??= new window.wildbond.THREE.MeshBasicNodeMaterial({ color: '#ff00ff', fog: false, toneMapped: false }); })`);
  await sleep(800);
  await page.shot(`${OUT}/${ID}-${TAG}-mask.png`, CLIP);
  out.errors = page.console.filter((l) => /error/i.test(l)).slice(0, 5);
  return out;
}
