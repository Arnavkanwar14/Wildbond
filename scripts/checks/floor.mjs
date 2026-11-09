// Forest floor dressing (NEXT-PLAN Stage 2 item 3): ferns, fallen logs, mushrooms. Reports counts
// and triangles per kind, shots in Mossglen from the follow camera and close to a log, a cost A/B
// (floor meshes hidden vs shown, alternated 4x in one session) and that a log blocks walking.
//   node scripts/browser.mjs scripts/checks/floor.mjs
const OUT = process.env.WILDBOND_OUT || 'C:/Users/Arnav/AppData/Local/Temp/claude/audit';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLIP = { x: 0, y: 0, width: 1600, height: 755, scale: 0.5 };
const KINDS = ['fern', 'log', 'mushrooms'];
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2); g.debug.toggle(false); g.weatherSystem.force('clear', true);
    window.__place = (x, z, f, hour) => { g.sky.hour = hour; g.sky.refreshEnvironment(); const V = g.THREE.Vector3; g.player.placeAt(new V(x, g.field.heightAt(x, z), z), f); g.player.cam.initialised = false; g.gfx.grade.snap(g.field.zoneAt(x, z)?.id ?? null); };
    window.__floor = (on) => { for (const m of g.forest.group.children) if (/:(fern|log|mushrooms):/.test(m.name)) m.visible = on; };
    window.__gpu = (n) => new Promise((res) => { const gpu = []; let k = 0;
      const f = async () => { k += 1; if (k % 4 === 0) { const ms = await g.gfx.gpuTime().catch(() => null); if (ms) gpu.push(ms); }
        if (k < n) requestAnimationFrame(f); else { gpu.sort((a, b) => a - b); res(gpu.length ? +gpu[gpu.length >> 1].toFixed(2) : null); } };
      requestAnimationFrame(f); }); })()`, 60000);
  await page.waitFor('window.wildbond.party.length > 0', 60000);
  const stats = await page.eval(`(() => { const g = window.wildbond; const out = {};
    for (const k of ${JSON.stringify(KINDS)}) out[k] = { count: g.forest.counts[k] || 0, tris: 0, meshes: 0 };
    for (const m of g.forest.group.children) { const k = m.name.split(':')[2]; if (!out[k]) continue;
      const geo = m.geometry; const per = (geo.index ? geo.index.count : geo.attributes.position.count) / 3; out[k].tris += per * geo.instanceCount; out[k].meshes += 1; }
    const trees = g.forest.placements.filter((p) => /oak|pine|birch/.test(p.variant));
    const open = (p) => !trees.some((t) => Math.hypot(t.x - p.x, t.z - p.z) < 6);
    const logs = g.forest.placements.filter((p) => p.variant === 'log' && open(p));
    const z = (p) => g.field.zoneAt(p.x, p.z)?.id; const inMoss = logs.filter((p) => z(p) === 'mossglen');
    return { kinds: out, firstLog: inMoss[0] ? { x: inMoss[0].x, z: inMoss[0].z, rot: inMoss[0].rot } : null, logsInMossglen: inMoss.length }; })()`);
  await page.eval('window.__place(-130, 80, -Math.PI * 0.6, 11)'); await sleep(3500);
  await page.shot(`${OUT}/floor-mossglen.png`, CLIP);
  const ab = { off: [], on: [] };
  for (let i = 0; i < 4; i += 1) {
    for (const on of [false, true]) { await page.eval(`window.__floor(${on})`); await sleep(400); ab[on ? 'on' : 'off'].push(await page.eval('window.__gpu(48)', 60000)); }
  }
  const log = stats.firstLog;
  let blocked = null;
  if (log) {
    // A fixed camera 3.5 m off the log's side looking at it (the follow camera can sit in a tree).
    const sx = log.x + Math.sin(log.rot) * 3.2; const sz = log.z + Math.cos(log.rot) * 3.2;
    await page.eval(`(() => { window.__place(${sx}, ${sz}, 0, 11); const g = window.wildbond; const c = g.gfx.camera; g.player.cameraLocked = true;
      const cx = ${log.x} + Math.sin(${log.rot}) * 4.2 + Math.cos(${log.rot}) * 1.5, cz = ${log.z} + Math.cos(${log.rot}) * 4.2 - Math.sin(${log.rot}) * 1.5;
      c.position.set(cx, g.field.heightAt(cx, cz) + 1.7, cz); c.lookAt(${log.x}, g.field.heightAt(${log.x}, ${log.z}) + 0.3, ${log.z}); })()`);
    await sleep(2500);
    await page.shot(`${OUT}/floor-log.png`, CLIP);
    await page.eval(`(() => { const g = window.wildbond; g.player.cameraLocked = false; g.player.cam.yaw = Math.atan2(${sx} - ${log.x}, ${sz} - ${log.z}); })()`);
    await sleep(500);
    const start = await page.eval('[window.wildbond.player.position.x, window.wildbond.player.position.z]');
    await page.eval(`window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', bubbles: true }))`);
    await sleep(2200);
    await page.eval(`window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW', bubbles: true }))`);
    const end = await page.eval('[window.wildbond.player.position.x, window.wildbond.player.position.z]');
    const before = Math.hypot(start[0] - log.x, start[1] - log.z);
    const after = Math.hypot(end[0] - log.x, end[1] - log.z);
    blocked = { before: +before.toFixed(2), after: +after.toFixed(2), crossed: Math.sign((start[0] - log.x) * Math.sin(log.rot) + (start[1] - log.z) * Math.cos(log.rot)) !== Math.sign((end[0] - log.x) * Math.sin(log.rot) + (end[1] - log.z) * Math.cos(log.rot)) };
  }
  const med = (a) => a.filter(Boolean).sort((x, y) => x - y)[a.length >> 1];
  return { stats, gpuMs: { off: ab.off, on: ab.on, offMed: med(ab.off), onMed: med(ab.on) }, blocked, errors: page.console.filter((l) => /error|invalid/i.test(l)).slice(0, 5) };
}
