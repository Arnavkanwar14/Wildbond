// Graphics tiers (NEXT-PLAN Stage 1): frame medians and GPU ms in the audit spots for one tier, plus the settings
// the tier actually applied. Run once per tier:
//   for t in low medium high; do WILDBOND_TAG=$t node scripts/browser.mjs scripts/checks/quality-tiers.mjs "http://localhost:5180/?notitle&quality=$t"; done
const OUT = process.env.WILDBOND_OUT || 'C:/Users/Arnav/AppData/Local/Temp/claude/audit';
const TAG = process.env.WILDBOND_TAG || 'tier';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2); g.debug.toggle(false);
    window.__place = (x, z, f, hour) => { g.sky.hour = hour; g.sky.refreshEnvironment(); const V = g.THREE.Vector3; g.player.placeAt(new V(x, g.field.heightAt(x, z), z), f); g.gfx.grade.snap(g.field.zoneAt(x, z)?.id ?? null); };
    window.__frames = (n) => new Promise((res) => { const ts = [], gpu = []; let last = performance.now();
      const f = async () => { const now = performance.now(); ts.push(now - last); last = now; if (ts.length % 6 === 0) { const ms = await g.gfx.gpuTime().catch(() => null); if (ms) gpu.push(ms); }
        if (ts.length < n) requestAnimationFrame(f); else { const med = (a) => a.length ? +a.sort((x, y) => x - y)[a.length >> 1].toFixed(2) : null; res({ frame: med(ts), gpu: med(gpu) }); } };
      requestAnimationFrame(f); }); })()`, 60000);
  await sleep(2000);
  const applied = await page.eval(`(() => { const g = window.wildbond, r = g.renderCfg; return { tier: g.quality, pixelRatio: +g.gfx.renderer.getPixelRatio().toFixed(2), shadow: g.sky.light.shadow.mapSize.x, ao: r.ao.enabled ? r.ao.samples : 0 }; })()`);
  const spots = {
    village: [30, 165, Math.PI * 0.8, 11], sunmeadow: [150, 110, Math.PI, 11], mossglen: [-130, 80, -Math.PI * 0.6, 11],
    silverrun: [-50, -40, Math.PI * 0.9, 11], cinder: [70, -60, Math.PI * 0.75, 16.5], dusk: [30, 165, Math.PI * 0.8, 18.3],
  };
  const ms = {};
  for (const [k, [x, z, f, h]] of Object.entries(spots)) {
    await page.eval(`window.__place(${x}, ${z}, ${f}, ${h})`); await sleep(3000);
    if (k === 'sunmeadow' || k === 'village') await page.shot(`${OUT}/${TAG}-${k}.png`, { x: 0, y: 0, width: 1600, height: 755, scale: 0.5 });
    ms[k] = await page.eval('window.__frames(90)', 60000);
  }
  return { applied, ms, errors: page.console.filter((l) => /error/i.test(l)).slice(0, 5) };
}
