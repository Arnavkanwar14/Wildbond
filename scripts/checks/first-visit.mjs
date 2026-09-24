// First-visit hitches: pipeline count and frame median each time the audit moves somewhere new.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2); g.debug.toggle(false);
    window.__place = (x, z, f, hour) => { g.sky.hour = hour; g.sky.refreshEnvironment(); const V = g.THREE.Vector3; g.player.placeAt(new V(x, g.field.heightAt(x, z), z), f); };
    window.__probe = (n) => new Promise((res) => { const p0 = g.gfx.renderer._pipelines.programs.vertex.size + g.gfx.renderer._pipelines.programs.fragment.size; const ts = []; let last = performance.now(); const f = () => { const now = performance.now(); ts.push(now - last); last = now; if (ts.length < n) requestAnimationFrame(f); else { const worst = Math.max(...ts); ts.sort((a, b) => a - b); res({ med: +ts[n >> 1].toFixed(1), worst: +worst.toFixed(0), newPrograms: g.gfx.renderer._pipelines.programs.vertex.size + g.gfx.renderer._pipelines.programs.fragment.size - p0 }); } }; requestAnimationFrame(f); }); })()`, 60000);
  await sleep(1500);
  const seq = [['village', 30, 165, 2.5, 11], ['sunmeadow', 150, 110, 3.1, 11], ['mossglen', -130, 80, -1.9, 11], ['silverrun', -50, -40, 2.8, 11], ['cinder', 70, -60, 2.4, 16.5], ['dusk', 30, 165, 2.5, 18.3], ['night', 30, 165, 2.5, 22], ['sunmeadow2', 150, 110, 3.1, 11]];
  const out = {};
  for (const [k, x, z, f, h] of seq) {
    await page.eval(`window.__place(${x}, ${z}, ${f}, ${h})`);
    out[k] = await page.eval('window.__probe(120)', 60000);
  }
  return out;
}
