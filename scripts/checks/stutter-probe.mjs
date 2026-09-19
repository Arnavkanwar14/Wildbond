// Finds periodic hitches: runs the real rAF loop for 20 s at the player's spawn and times each
// timer-driven system by wrapping it, then lists the slow frames and what ran in them.
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 240000);
  return page.eval(`(async () => {
    const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2);
    await new Promise((r) => setTimeout(r, 4000));
    const marks = [];
    const wrap = (obj, name, label) => { const f = obj[name].bind(obj); obj[name] = (...a) => { const t = performance.now(); const r = f(...a); marks.push([label, t, performance.now() - t]); return r; }; };
    wrap(g.sky, 'refreshEnvironment', 'envRefresh');
    wrap(g.wild, 'update', 'wild');
    wrap(g, 'save', 'save');
    wrap(g.gfx, 'render', 'render');
    const frames = []; let last = performance.now(); let run = true;
    const tick = () => { const n = performance.now(); frames.push([n, n - last]); last = n; if (run) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
    await new Promise((r) => setTimeout(r, 20000)); run = false;
    const slow = frames.filter(([, d]) => d > 40).map(([t, d]) => ({ at: Math.round(t), ms: Math.round(d),
      during: marks.filter(([, s, dur]) => s > t - d - 5 && s < t + 5 && dur > 4).map(([l, , dur]) => l + ':' + Math.round(dur)) }));
    const by = {}; for (const [l, , d] of marks) { by[l] ??= { n: 0, max: 0, over10: 0 }; by[l].n += 1; by[l].max = Math.max(by[l].max, Math.round(d)); if (d > 10) by[l].over10 += 1; }
    const sorted = frames.map(([, d]) => d).sort((a, b) => a - b);
    return { frames: frames.length, median: +sorted[Math.floor(sorted.length / 2)].toFixed(1), p99: +sorted[Math.floor(sorted.length * 0.99)].toFixed(1), slow: slow.slice(0, 20), systems: by, wild: g.wild.creatures.length };
  })()`, 90000);
}
