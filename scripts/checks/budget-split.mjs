// Budget split at the village at dusk: each system hidden in turn, alternated in one session.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2); g.debug.toggle(false); g.sky.hour = 18.3;
    const V = g.THREE.Vector3; g.player.placeAt(new V(30, g.field.heightAt(30, 165), 165), Math.PI * 0.8);
    window.__frames = (n) => new Promise((res) => { const ts = []; let last = performance.now(); const f = () => { const now = performance.now(); ts.push(now - last); last = now; if (ts.length < n) requestAnimationFrame(f); else { ts.sort((a, b) => a - b); res(+ts[n >> 1].toFixed(1)); } }; requestAnimationFrame(f); }); })()`);
  await sleep(3000);
  const T = {
    forestShadow: 'for (const m of g.forest.group.children) m.castShadow = v',
    cards: 'for (const m of g.forest.group.children) if (m.name.startsWith(`cards`)) m.visible = v',
    leaves: 'for (const m of g.forest.group.children) if (m.name.startsWith(`leaves`)) m.visible = v',
    bark: 'for (const m of g.forest.group.children) if (m.name.startsWith(`bark`)) m.visible = v',
  };
  const out = { base: await page.eval('window.__frames(60)'), tris: await page.eval(`(() => { const t = {}; for (const m of window.wildbond.forest.group.children) { const k = m.name.split('-')[0]; t[k] = (t[k] || 0) + (m.geometry.index ? m.geometry.index.count / 3 : 0) * m.geometry.instanceCount; } return t; })()`) };
  for (const [k, code] of Object.entries(T)) {
    const on = [], off = [];
    for (let i = 0; i < 5; i += 1) {
      await page.eval(`(() => { const g = window.wildbond; const v = false; ${code}; })()`); await sleep(400); off.push(await page.eval('window.__frames(45)'));
      await page.eval(`(() => { const g = window.wildbond; const v = true; ${code}; })()`); await sleep(400); on.push(await page.eval('window.__frames(45)'));
    }
    const med = (a) => [...a].sort((x, y) => x - y)[a.length >> 1]; out[k] = +(med(on) - med(off)).toFixed(1);
  }
  out.draws = await page.eval('window.wildbond.gfx.renderer.info.render.drawCalls');
  return out;
}
