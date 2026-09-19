// Sunmeadow full frame, measured 5 times with grass on/off alternating, to see bench noise.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 180000);
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2); g.flying = true; g.debug.toggle(false); g.sky.hour = 12; g.sky.refreshEnvironment();
    const V = g.THREE.Vector3, cx = 142, cz = 92;
    g.fly.lookFrom(new V(cx, g.field.heightAt(cx, cz + 7) + 3.2, cz + 7), new V(cx, g.field.heightAt(cx, cz - 3) + 0.2, cz - 3));
    window.__frames = (n) => new Promise((res) => { const ts = []; let last = performance.now(); const f = () => { const now = performance.now(); ts.push(now - last); last = now; if (ts.length < n) requestAnimationFrame(f); else { ts.sort((a, b) => a - b); res(+ts[n >> 1].toFixed(1)); } }; requestAnimationFrame(f); }); })()`);
  await sleep(1500);
  const on = [], off = [];
  for (let k = 0; k < 5; k += 1) {
    await page.eval('window.wildbond.grass.mesh.visible = true'); await sleep(400); on.push(await page.eval('window.__frames(90)', 30000));
    await page.eval('window.wildbond.grass.mesh.visible = false'); await sleep(400); off.push(await page.eval('window.__frames(90)', 30000));
  }
  return { on, off };
}
