// Builds the Recast nav mesh off the main thread (src/world/nav.js sends the triangles and the
// recast config; generation takes ~4.5 s for the whole valley) and sends back the serialised mesh.
import { init, exportNavMesh } from 'recast-navigation';
import { generateTiledNavMesh } from 'recast-navigation/generators';

self.onmessage = async ({ data }) => {
  await init();
  const t0 = performance.now();
  const r = generateTiledNavMesh(data.positions, data.indices, data.config);
  if (!r.success) { self.postMessage({ error: String(r.error?.name ?? r.error ?? 'failed') }); return; }
  const bytes = exportNavMesh(r.navMesh);
  self.postMessage({ bytes, generate: performance.now() - t0 }, [bytes.buffer]);
};
