// Audio bus layout (data/audio.json mix). Taps an analyser after each bus (effects, music,
// ambience) and after the limiter, then sets each settings slider to 0 in turn through
// screens.apply(): only that bus may go silent (master silences all). Also checks the slider
// curve (0.5 -> 0.25 gain), that the music ducks under a dialogue blip, and that a deliberately
// overloaded burst stays under 0 dBFS after the limiter. Runs muted (--mute-audio): analysers
// still see the signal.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.eval(`(async () => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2); g.sky.hour = 10;
    g.sfx.unlock(); await g.sfx.ctx.resume();
    const ctx = g.sfx.ctx; const tap = (node) => { const a = ctx.createAnalyser(); a.fftSize = 2048; node.connect(a); return a; };
    window.__taps = { effects: tap(g.sfx.buses.effects), music: tap(g.sfx.buses.music), ambience: tap(g.sfx.buses.ambience), out: tap(g.sfx.ceiling), pre: tap(g.sfx.master) };
    // Peak/rms per tap over ms; plays an effects voice every 120 ms so the effects bus has signal.
    window.__measure = async (ms, voice = 'tick') => { const T = window.__taps; const r = {}; for (const k in T) r[k] = { rms: 0, peak: 0, n: 0 };
      const buf = new Float32Array(2048); const end = performance.now() + ms; let next = 0;
      while (performance.now() < end) { if (voice && performance.now() > next) { g.sfx.play(voice); next = performance.now() + 120; }
        for (const k in T) { T[k].getFloatTimeDomainData(buf); let s = 0, p = 0; for (const v of buf) { s += v * v; p = Math.max(p, Math.abs(v)); } r[k].rms += Math.sqrt(s / buf.length); r[k].peak = Math.max(r[k].peak, p); r[k].n += 1; }
        await new Promise((res) => setTimeout(res, 15)); }
      for (const k in r) { r[k] = { rms: +(r[k].rms / r[k].n).toFixed(5), peakDb: r[k].peak > 0 ? +(20 * Math.log10(r[k].peak)).toFixed(2) : -Infinity }; } return r; };
    window.__set = (over) => { Object.assign(g.screens.settings, { master: 1, music: 1, ambience: 1, sfx: 1 }, over); g.screens.apply(); };
    return ctx.state; })()`);
  const out = { state: await page.eval('window.wildbond.sfx.ctx.state') };
  await sleep(2500);   // the soundscape builds its graph on the next frame; let beds and music start
  const SILENT = 1e-5;
  const cases = { all: {}, master: { master: 0 }, effects: { sfx: 0 }, music: { music: 0 }, ambience: { ambience: 0 } };
  out.cases = {};
  let pass = out.state === 'running';
  for (const [name, over] of Object.entries(cases)) {
    await page.eval(`window.__set(${JSON.stringify(over)})`);
    await sleep(400);
    const m = await page.eval('window.__measure(2500)', 30000);
    const silent = Object.fromEntries(['effects', 'music', 'ambience', 'out'].map((k) => [k, m[k].rms < SILENT]));
    let ok;
    if (name === 'all') ok = !silent.effects && !silent.music && !silent.ambience && !silent.out;
    else if (name === 'master') ok = silent.out && !silent.effects && !silent.music && !silent.ambience;
    else ok = silent[name] && !silent.out && ['effects', 'music', 'ambience'].filter((k) => k !== name).every((k) => !silent[k]);
    out.cases[name] = { ok, rms: Object.fromEntries(Object.entries(m).map(([k, v]) => [k, v.rms])) };
    pass = pass && ok;
  }
  // Slider curve: 0.5 -> 0.25 (-12 dB), saved values untouched.
  await page.eval(`window.__set({ music: 0.5 })`); await sleep(300);
  out.curve = await page.eval(`({ musicGain: +window.wildbond.sfx.buses.music.gain.value.toFixed(4), saved: window.wildbond.screens.settings.music })`);
  pass = pass && Math.abs(out.curve.musicGain - 0.25) < 0.01 && out.curve.saved === 0.5;
  // Ducking: a dialogue blip dips the music duck node, which then recovers.
  await page.eval(`window.__set({})`);
  out.duck = await page.eval(`(async () => { const s = window.wildbond.sfx; s.play('blipWarm'); await new Promise((r) => setTimeout(r, 90)); const low = s.musicDuck.gain.value;
    await new Promise((r) => setTimeout(r, 1500)); return { lowDb: +(20 * Math.log10(low)).toFixed(2), afterDb: +(20 * Math.log10(s.musicDuck.gain.value)).toFixed(2) }; })()`);
  pass = pass && out.duck.lowDb < -2 && out.duck.afterDb > -0.3;
  // Overload: many hits at x12 gain at once. Pre-limiter must exceed 0 dBFS, the output must not.
  out.burst = await page.eval(`(async () => { const s = window.wildbond.sfx; const go = () => { for (const v of ['crit', 'break', 'hit', 'strong', 'faint']) s.play(v, { gain: 12 }); };
    go(); setTimeout(go, 150); setTimeout(go, 300); const m = await window.__measure(900, null); return { preDb: m.pre.peakDb, outDb: m.out.peakDb }; })()`, 30000);
  pass = pass && out.burst.preDb > 0 && out.burst.outDb < 0;
  out.pass = pass;
  return out;
}
