// Dusk cost split at the audit's village spot: same session, toggle one suspect at a time.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  const kids = await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2); g.debug.toggle(false);
    const place = (h) => { g.sky.hour = h; g.sky.refreshEnvironment(); const V = g.THREE.Vector3; g.player.placeAt(new V(30, g.field.heightAt(30, 165), 165), Math.PI * 0.8); };
    window.__hour = place; place(18.3);
    window.__frames = (n) => new Promise((res) => { const ts = []; let last = performance.now(); const f = () => { const now = performance.now(); ts.push(now - last); last = now; if (ts.length < n) requestAnimationFrame(f); else { ts.sort((a, b) => a - b); res(+ts[n >> 1].toFixed(1)); } }; requestAnimationFrame(f); });
    return g.gfx.scene.children.map((o, i) => i + ':' + (o.name || o.type) + ':' + o.visible); })()`, 60000);
  await sleep(3000);
  const out = { kids, dusk: await page.eval('window.__frames(60)') };
  await page.eval('window.__hour(12)'); await sleep(2500); out.noon = await page.eval('window.__frames(60)');
  await page.eval('window.__hour(18.3)'); await sleep(2500); out.duskAgain = await page.eval('window.__frames(60)');
  const tests = {
    lights: `g.gfx.scene.traverse((o) => { if (o.isPointLight) o.intensity = v ? o.userData.k ?? o.intensity : ((o.userData.k = o.intensity), 0); })`,
    skyExtras: `g.gfx.scene.children.forEach((o) => { if ((o.isPoints || (o.isMesh && !o.name)) ) { if (!v) { o.userData.vis = o.visible; o.visible = false; } else o.visible = o.userData.vis ?? o.visible; } })`,
    grass: 'g.grass.mesh.visible = v',
    shadows: 'g.sky.sun ? (g.sky.sun.castShadow = v) : null',
  };
  for (const [k, code] of Object.entries(tests)) {
    await page.eval(`(() => { const g = window.wildbond; const v = false; ${code}; })()`); await sleep(2500);
    out['no-' + k] = await page.eval('window.__frames(60)');
    await page.eval(`(() => { const g = window.wildbond; const v = true; ${code}; })()`); await sleep(2500);
  }
  out.exposure = await page.eval('window.wildbond.gfx.renderer.toneMappingExposure');
  return out;
}
