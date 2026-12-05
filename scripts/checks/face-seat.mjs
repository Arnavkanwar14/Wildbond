// Where every creature's procedural face parts sit (local positions of the non-skinned meshes), and
// how long each species takes to build. Run before and after a change to how bodies are built and
// diff: the mouth is seated by a ray cast on the body, so a body change can move it.
//   WILDBOND_TAG=before node scripts/browser.mjs scripts/checks/face-seat.mjs
import { writeFileSync } from 'node:fs';
const OUT = process.env.WILDBOND_OUT || 'C:/Users/Arnav/AppData/Local/Temp/claude/audit';
const TAG = process.env.WILDBOND_TAG || 'now';
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  // A check's own import is a separate module instance: it must load the models itself.
  const res = await page.eval(`(async () => { const m = await import('/src/art/creatures.js'); await m.preloadModels(window.wildbond.gfx.renderer);
    const out = {}; const ms = {};
    for (const id of m.PLAYABLE_IDS) {
      const t0 = performance.now(); const c = m.buildCreature(id); ms[id] = Math.round(performance.now() - t0);
      c.group.updateMatrixWorld(true);
      const inv = c.group.matrixWorld.clone().invert(); const V = new (window.wildbond.THREE.Vector3)();
      const parts = [];
      c.group.traverse((o) => { if (o.isMesh && !o.isSkinnedMesh) { V.setFromMatrixPosition(o.matrixWorld).applyMatrix4(inv); parts.push([o.name || o.material?.name || 'mesh', +V.x.toFixed(3), +V.y.toFixed(3), +V.z.toFixed(3)]); } });
      out[id] = parts;
    }
    return { out, ms }; })()`, 600000);
  writeFileSync(`${OUT}/${TAG}-faces.json`, JSON.stringify(res.out, null, 1));
  const total = Object.values(res.ms).reduce((a, b) => a + b, 0);
  return { totalBuildMs: total, slowest: Object.entries(res.ms).sort((a, b) => b[1] - a[1]).slice(0, 6), file: `${OUT}/${TAG}-faces.json` };
}
