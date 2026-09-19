// Sunmeadow frame, hiding each top-level scene child in turn (grass excluded), plus AO off.
//   node scripts/browser.mjs scripts/checks/meadow-cost2.mjs
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 180000);
  const names = await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2); g.flying = true; g.debug.toggle(false); g.sky.hour = 12; g.sky.refreshEnvironment();
    const V = g.THREE.Vector3, cx = 142, cz = 92;
    g.fly.lookFrom(new V(cx, g.field.heightAt(cx, cz + 7) + 3.2, cz + 7), new V(cx, g.field.heightAt(cx, cz - 3) + 0.2, cz - 3));
    g.grass.mesh.visible = false;
    window.__frames = (n) => new Promise((res) => { const ts = []; let last = performance.now(); const f = () => { const now = performance.now(); ts.push(now - last); last = now; if (ts.length < n) requestAnimationFrame(f); else { ts.sort((a, b) => a - b); res(+ts[n >> 1].toFixed(1)); } }; requestAnimationFrame(f); });
    return g.gfx.scene.children.map((o, i) => i + ':' + (o.name || o.type) + (o.visible ? '' : '(hidden)')); })()`);
  await sleep(1500);
  const out = { names, noGrass: await page.eval('window.__frames(90)', 30000) };
  const n = names.length;
  for (let i = 0; i < n; i += 1) {
    if (names[i].includes('(hidden)') || /Light|Camera/.test(names[i])) continue;
    await page.eval(`window.wildbond.gfx.scene.children[${i}].visible = false`); await sleep(500);
    out['hide ' + names[i]] = await page.eval('window.__frames(60)', 30000);
    await page.eval(`window.wildbond.gfx.scene.children[${i}].visible = true`);
  }
  await page.eval('window.wildbond.gfx.scene.visible = false'); await sleep(500);
  out.emptyScene = await page.eval('window.__frames(60)', 30000);
  return out;
}
