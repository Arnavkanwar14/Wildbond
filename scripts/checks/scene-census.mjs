// What is in the scene after boot: object counts by type and the biggest triangle sources.
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.loop', 120000);
  return page.eval(`(() => {
    const g = window.wildbond; const counts = {}; const big = [];
    g.gfx.scene.traverse((o) => { counts[o.type] = (counts[o.type] || 0) + 1;
      if (o.geometry) { const idx = o.geometry.index; const tris = (idx ? idx.count : o.geometry.attributes.position.count) / 3 * (o.isInstancedMesh ? o.count : 1); if (tris > 50000) big.push([o.name || o.type, o.parent && o.parent.name, Math.round(tris)]); } });
    return { counts, big: big.sort((a, b) => b[2] - a[2]).slice(0, 12), timings: g.timings, children: g.gfx.scene.children.map((c) => c.name || c.type) };
  })()`, 60000);
}
