// CPU profile of boot + warm-up (Chrome DevTools Protocol sampling profiler): self time by
// function and by source file, top entries, so boot work is cut where it is actually spent.
//   node scripts/browser.mjs scripts/checks/warm-profile.mjs
export default async function (page) {
  await page.send('Profiler.enable');
  await page.send('Profiler.setSamplingInterval', { interval: 500 });
  await page.send('Profiler.start');
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  const { profile } = await page.send('Profiler.stop');
  const byId = new Map(profile.nodes.map((n) => [n.id, n]));
  const self = new Map();
  const dt = profile.timeDeltas;
  profile.samples.forEach((id, i) => self.set(id, (self.get(id) || 0) + (dt[i] || 0)));
  const fn = new Map();
  const file = new Map();
  for (const [id, us] of self) {
    const cf = byId.get(id).callFrame;
    const short = (cf.url || '(native)').replace(/^.*\/(src|node_modules|@fs)\//, '$1/').replace(/\?.*$/, '');
    const key = `${cf.functionName || '(anon)'} ${short}:${cf.lineNumber + 1}`;
    fn.set(key, (fn.get(key) || 0) + us);
    file.set(short, (file.get(short) || 0) + us);
  }
  const top = (m, n) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, us]) => `${Math.round(us / 1000)} ms  ${k}`);
  const timings = await page.eval('window.wildbond.timings');
  return { timings, functions: top(fn, 30), files: top(file, 15) };
}
