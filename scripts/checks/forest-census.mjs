// Forest census: placements per variant, card vertices per part, and frame time with each
// part group (bark / leaves / cards) and bushes hidden in turn.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 240000);
  const info = await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2); g.flying = true; g.debug.toggle(false);
    const V = g.THREE.Vector3; g.fly.lookFrom(new V(-141, g.field.heightAt(-141, 77) + 2.1, 77), new V(-150, g.field.heightAt(-150, 66) + 1.2, 66));
    window.__frames = (n) => new Promise((res) => { const ts = []; let last = performance.now(); const f = () => { const now = performance.now(); ts.push(now - last); last = now; if (ts.length < n) requestAnimationFrame(f); else { ts.sort((a, b) => a - b); res(+ts[n >> 1].toFixed(1)); } }; requestAnimationFrame(f); });
    const verts = {}; for (const m of g.forest.group.children) { const k = m.name.split('-')[0] + ':' + m.name.split(':')[2]; verts[k] = (verts[k] || 0) + m.geometry.attributes.position.count * m.geometry.instanceCount; }
    return { counts: g.forest.counts, meshes: g.forest.meshes, verts, forestMs: g.timings.forest }; })()`, 60000);
  await sleep(1000);
  const out = { info, all: await page.eval('window.__frames(15)', 120000) };
  for (const f of ['cards', 'bush', 'leaves']) {
    await page.eval(`(() => { for (const m of window.wildbond.forest.group.children) m.visible = !m.name.includes('${f}'); })()`); await sleep(500);
    out['no-' + f] = await page.eval('window.__frames(15)', 120000);
  }
  return out;
}
