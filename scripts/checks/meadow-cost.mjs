// Where the Sunmeadow frame goes: the same view with one system hidden at a time.
//   node scripts/browser.mjs scripts/checks/meadow-cost.mjs
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 180000);
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2); g.flying = true; g.debug.toggle(false); g.sky.hour = 12; g.sky.refreshEnvironment();
    const V = g.THREE.Vector3, cx = 142, cz = 92;
    g.fly.lookFrom(new V(cx, g.field.heightAt(cx, cz + 7) + 3.2, cz + 7), new V(cx, g.field.heightAt(cx, cz - 3) + 0.2, cz - 3));
    window.__frames = (n) => new Promise((res) => { const ts = []; let last = performance.now(); const f = () => { const now = performance.now(); ts.push(now - last); last = now; if (ts.length < n) requestAnimationFrame(f); else { ts.sort((a, b) => a - b); res(+ts[n >> 1].toFixed(1)); } }; requestAnimationFrame(f); }); })()`);
  await sleep(1500);
  const out = { all: await page.eval('window.__frames(90)', 30000) };
  const toggles = {
    grass: 'g.grass.mesh.visible = v',
    grassShadowRecv: 'g.grass.mesh.receiveShadow = v; g.grass.mesh.material.needsUpdate = true',
    forest: 'g.forest.group ? (g.forest.group.visible = v) : g.gfx.scene.traverse((o) => { if (/tree|forest/i.test(o.name)) o.visible = v; })',
    shadows: 'g.gfx.renderer.shadowMap.enabled = v',
  };
  for (const [k, code] of Object.entries(toggles)) {
    await page.eval(`(() => { const g = window.wildbond; const v = false; ${code}; })()`); await sleep(800);
    out['no-' + k] = await page.eval('window.__frames(90)', 30000);
    await page.eval(`(() => { const g = window.wildbond; const v = true; ${code}; })()`); await sleep(800);
  }
  out.blades = await page.eval('window.wildbond.grass.blades');
  out.canvas = await page.eval('[window.wildbond.gfx.renderer.domElement.width, window.wildbond.gfx.renderer.domElement.height]');
  return out;
}
