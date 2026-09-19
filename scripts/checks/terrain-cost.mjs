// Terrain cost split: shadow casting off; fragment cost via a flat material swap.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 180000);
  const info = await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2); g.flying = true; g.debug.toggle(false); g.sky.hour = 12; g.sky.refreshEnvironment();
    const V = g.THREE.Vector3, cx = 142, cz = 92;
    g.fly.lookFrom(new V(cx, g.field.heightAt(cx, cz + 7) + 3.2, cz + 7), new V(cx, g.field.heightAt(cx, cz - 3) + 0.2, cz - 3));
    g.grass.mesh.visible = false;
    window.__t = g.gfx.scene.getObjectByName('terrain');
    window.__frames = (n) => new Promise((res) => { const ts = []; let last = performance.now(); const f = () => { const now = performance.now(); ts.push(now - last); last = now; if (ts.length < n) requestAnimationFrame(f); else { ts.sort((a, b) => a - b); res(+ts[n >> 1].toFixed(1)); } }; requestAnimationFrame(f); });
    const geo = window.__t.geometry; return { tris: geo.index.count / 3, verts: geo.attributes.position.count }; })()`);
  await sleep(1500);
  const out = { info };
  out.base = await page.eval('window.__frames(90)', 30000);
  await page.eval('window.__t.castShadow = false'); await sleep(600);
  out.noCast = await page.eval('window.__frames(90)', 30000);
  await page.eval('window.__t.castShadow = true; window.__keep = window.__t.material; window.__t.material = new window.wildbond.THREE.MeshStandardNodeMaterial({ color: 0x557744 })'); await sleep(3000);
  out.flatMaterial = await page.eval('window.__frames(90)', 30000);
  await page.eval('window.__t.material = window.__keep; window.__t.visible = false'); await sleep(1500);
  out.hidden = await page.eval('window.__frames(90)', 30000);
  await page.eval('window.__t.visible = true'); await sleep(1500);
  out.baseAgain = await page.eval('window.__frames(90)', 30000);
  return out;
}
