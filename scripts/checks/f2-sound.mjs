// F2 soundscape: an analyser on the master bus. Explore must be audible; battle music must be
// brighter (higher spectral centroid); footsteps while walking ~= distance / stride.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const press = (code, up = true) => `(() => { window.dispatchEvent(new KeyboardEvent('keydown', { code: '${code}' })); ${up ? `setTimeout(() => window.dispatchEvent(new KeyboardEvent('keyup', { code: '${code}' })), 60);` : ''} })()`;
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2); g.sky.hour = 10; })()`);
  await page.eval(press('ShiftLeft')); await sleep(1500);
  await page.eval(`(() => { const g = window.wildbond; const ctx = g.sfx.ctx; const a = ctx.createAnalyser(); a.fftSize = 2048; g.sfx.master.connect(a); window.__an = a;
    window.__measure = async (ms) => { const bins = new Float32Array(a.frequencyBinCount); const t = new Float32Array(a.fftSize); let rms = 0, cen = 0, n = 0; const end = performance.now() + ms;
      while (performance.now() < end) { a.getFloatTimeDomainData(t); let s = 0; for (const v of t) s += v * v; rms += Math.sqrt(s / t.length);
        a.getFloatFrequencyData(bins); let num = 0, den = 0; bins.forEach((db, i) => { const m = Math.pow(10, db / 20); num += m * i * ctx.sampleRate / a.fftSize; den += m; }); cen += den ? num / den : 0; n += 1; await new Promise((r) => setTimeout(r, 50)); }
      return { rms: +(rms / n).toFixed(4), centroid: Math.round(cen / n) }; };
    const V = g.THREE.Vector3; g.player.placeAt(new V(-40, g.field.heightAt(-40, -10), -10), Math.PI); return ctx.state; })()`);
  const out = { state: await page.eval('window.wildbond.sfx.ctx.state') };
  await sleep(1500);
  out.explore = await page.eval('window.__measure(4000)', 30000);
  // Walk 5 s and count steps.
  await page.eval(`(() => { const s = window.wildbond.sound; window.__steps = 0; const f = s.step.bind(s); s.step = (...a) => { window.__steps += 1; f(...a); }; window.__p0 = window.wildbond.player.position.clone(); })()`);
  await page.eval(press('KeyW', false)); await sleep(5000); await page.eval(`window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW' }))`);
  out.walk = await page.eval(`({ steps: window.__steps, metres: +window.wildbond.player.position.distanceTo(window.__p0).toFixed(1) })`);
  await page.eval(`(async () => { const g = window.wildbond; g.battle.autoGrade = null; g.battle.autoChoose = null; await g.debugBattle('emberfly', 4); })()`, 30000);
  await sleep(4000);
  out.battle = await page.eval('window.__measure(4000)', 30000);
  return out;
}
