// Where does the forest's GPU time go? In three views (fixed cameras, 11:00 clear), GPU medians
// with the forest shown, with its leaf cards hidden, with the far LOD forced off (when the build
// has one) and with the whole forest hidden, alternated in one session; plus triangles per part.
//   WILDBOND_TAG=x node scripts/browser.mjs scripts/checks/forest-cost.mjs
const OUT = process.env.WILDBOND_OUT || 'C:/Users/Arnav/AppData/Local/Temp/claude/audit';
const TAG = process.env.WILDBOND_TAG || 'now';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLIP = { x: 0, y: 0, width: 1600, height: 755, scale: 0.5 };
const VIEWS = {
  south: [24, 140, 14, 100, -110, 10],
  vista: [112, -178, 6, 30, 120, 0],
  mossEdge: [-60, 100, 3, -170, 60, 6],
  trunks: [-128, 84, 1.8, -146, 64, 2.5],
};
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2); g.debug.toggle(false); })()`);
  await page.waitFor('window.wildbond.party.length > 0', 60000);
  const tris = await page.eval(`(() => { const g = window.wildbond; const out = {};
    for (const m of g.forest.group.children) { const part = m.name.split('-')[0]; const geo = m.geometry;
      out[part] = (out[part] || 0) + (geo.index ? geo.index.count : geo.attributes.position.count) / 3 * geo.instanceCount; }
    for (const k in out) out[k] = Math.round(out[k] / 1000) + 'k'; return out; })()`);
  await page.eval(`(() => { const g = window.wildbond; g.weatherSystem.force('clear', true); g.sky.hour = 11; g.sky.refreshEnvironment(); g.player.cameraLocked = true;
    window.__view = (x, z, up, lx, lz, lup) => { const h = (a, b) => g.field.heightAt(a, b); const V = g.THREE.Vector3;
      g.player.placeAt(new V(x, h(x, z), z), 0); g.gfx.grade.snap(g.field.zoneAt(x, z)?.id ?? null);
      const c = g.gfx.camera; c.position.set(x, h(x, z) + up, z); c.lookAt(lx, h(lx, lz) + lup, lz); };
    window.__mode = (m) => { g.forest.group.visible = m !== 'none';
      if (g.forest.lod) { g.forest.lod.forceNear = m === 'nolod'; g.forest.lod.update(g.gfx.camera, true); }
      else for (const c of g.forest.group.children) if (c.name.startsWith('cards-')) c.visible = true;
      if (m === 'nocards') for (const c of g.forest.group.children) if (c.name.startsWith('cards-')) c.visible = false; };
    window.__gpu = (n) => new Promise((res) => { const gpu = []; let k = 0;
      const f = async () => { k += 1; if (k % 4 === 0) { const ms = await g.gfx.gpuTime().catch(() => null); if (ms) gpu.push(ms); }
        if (k < n) requestAnimationFrame(f); else { gpu.sort((a, b) => a - b); res(gpu.length ? +gpu[gpu.length >> 1].toFixed(2) : null); } };
      requestAnimationFrame(f); }); })()`);
  const hasLod = await page.eval('!!window.wildbond.forest.lod');
  const modes = hasLod ? ['all', 'nolod', 'nocards', 'none'] : ['all', 'nocards', 'none'];
  const out = {};
  for (const [k, v] of Object.entries(VIEWS)) {
    await page.eval(`window.__mode('all'); window.__view(${v.join(',')})`);
    // The trunk view frames the nearest oak from 6 m, looking at its lower trunk and roots.
    if (k === 'trunks') await page.eval(`(() => { const g = window.wildbond; const oaks = g.forest.placements.filter((p) => p.variant === 'oak');
      const solid = g.forest.placements.filter((p) => /oak|pine|birch|bush|rock/.test(p.variant));
      const clear = (x, z) => !solid.some((p) => Math.hypot(p.x - x, p.z - z) < 3.5);
      const t = oaks.filter((o) => clear(o.x + 5.5, o.z + 2.5)).sort((a, b) => Math.hypot(a.x - ${v[0]}, a.z - ${v[1]}) - Math.hypot(b.x - ${v[0]}, b.z - ${v[1]}))[0];
      const cx = t.x + 5.5, cz = t.z + 2.5; const c = g.gfx.camera; c.position.set(cx, g.field.heightAt(cx, cz) + 1.6, cz); c.lookAt(t.x, t.y + 2.2, t.z); })()`);
    await sleep(2500);
    await page.shot(`${OUT}/${TAG}-forest-${k}.png`, CLIP);
    const runs = Object.fromEntries(modes.map((m) => [m, []]));
    for (let i = 0; i < 3; i += 1) for (const m of modes) { await page.eval(`window.__mode('${m}')`); await sleep(300); runs[m].push(await page.eval('window.__gpu(32)', 60000)); }
    out[k] = Object.fromEntries(modes.map((m) => [m, runs[m].sort((a, b) => a - b)[1]]));
  }
  await page.eval(`window.__mode('all')`);
  return { tris, gpu: out, errors: page.console.filter((l) => /error/i.test(l)).slice(0, 5) };
}
