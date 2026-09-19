// CPU-profiles the first frame after a warmed species is added to the scene; prints the
// functions with the most self time.
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.loop', 120000);
  await new Promise((r) => setTimeout(r, 6000));
  await page.eval(`(async () => {
    const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2); g.loop.stop();
    const dev = g.gfx.renderer.backend.device;
    for (let i = 0; i < 4; i += 1) { g.gfx.render(); await dev.queue.onSubmittedWorkDone(); }
    window.__mod = await import('/src/art/creatures.js');
    window.__c = window.__mod.buildCreature('bramblehog');
    window.__c.group.position.copy(g.player.position).add(new g.THREE.Vector3(2, 0, 2));
  })()`, 60000);
  await page.send('Profiler.enable');
  await page.send('Profiler.setSamplingInterval', { interval: 100 });
  await page.send('Profiler.start');
  const ms = await page.eval(`(async () => { const g = window.wildbond; g.gfx.scene.add(window.__c.group); const t = performance.now(); g.gfx.render(); const cpu = performance.now() - t; await g.gfx.renderer.backend.device.queue.onSubmittedWorkDone(); return { cpu: Math.round(cpu), all: Math.round(performance.now() - t) }; })()`, 60000);
  const { profile } = await page.send('Profiler.stop');
  const self = new Map();
  const byId = new Map(profile.nodes.map((n) => [n.id, n]));
  const dt = profile.timeDeltas;
  profile.samples.forEach((id, i) => { const n = byId.get(id); const k = `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').pop()}:${n.callFrame.lineNumber}`; self.set(k, (self.get(k) || 0) + (dt[i] || 0) / 1000); });
  const top = [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, v]) => `${v.toFixed(1).padStart(7)} ms  ${k}`);
  return { ms, top };
}
