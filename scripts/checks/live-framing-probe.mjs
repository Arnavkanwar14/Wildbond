// Live fight framing in game: starts a fight, turns the camera to look at the fight from the far side
// (the foe between camera and apprentice), then watches whether framing.js turns it back within 2 s,
// and how often your creature's screen box overlaps the apprentice's during a scripted fight.
//   node scripts/browser.mjs scripts/checks/live-framing-probe.mjs "http://localhost:5180/?notitle&live"
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.waitFor('window.wildbond.prologue.active', 60000).catch(() => {});
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(0); g.debug?.toggle?.(false); })()`);
  await page.waitFor('window.wildbond.party.length > 0', 60000);
  await page.eval(`(() => { const g = window.wildbond; g.sky.hour = 11; g.weatherSystem.force('clear', true);
    const x = 150, z = 110; g.player.placeAt(new g.THREE.Vector3(x, g.field.heightAt(x, z), z), Math.PI); g.player.cam.initialised = false; })()`);
  await sleep(2500);
  await page.eval(`(() => { const g = window.wildbond; const L = g.live;
    L.autoCommand = (F) => { if (F.ally.act) return null; const i = F.view().moves.findIndex((m) => m.cool <= 0); return i >= 0 ? i : null; };
    L.autoParry = (F) => { const z = F.threat(); return z && z.parryable && z.pressed === null && F.time >= z.impact - 0.05 ? F.time : null; };
    return g.debugLive('bramblehog', 'territorial'); })()`);
  await page.waitFor(`window.wildbond.modes.name === 'live'`, 20000);
  await sleep(500);
  return page.eval(`(async () => { const g = window.wildbond; const cam = g.player.cam; const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const box = (obj, h) => { const v = new g.THREE.Vector3(); const pts = [0, h].map((y) => { v.copy(obj).setY(obj.y + y).project(g.gfx.camera); return { x: v.x, y: v.y, z: v.z }; }); return pts; };
    const before = cam.yaw;
    // Look from the foe's side: yaw that puts the camera beyond the foe.
    const p = g.player.position, f = g.live.fight.foe.at;
    cam.yaw = Math.atan2(f.x - p.x, f.z - p.z);
    const forced = cam.yaw;
    const trace = [];
    for (let i = 0; i < 20; i += 1) { await wait(100); trace.push(+cam.yaw.toFixed(3)); }
    // Cover: share of frames over 6 s where the creature's head point is within the apprentice's screen column.
    let covered = 0, n = 0, lastLook = cam.lastLook;
    for (let i = 0; i < 60 && !g.live.fight.over; i += 1) { await wait(100);
      const a = g.companion.built.group.position.clone().setY(g.companion.built.group.position.y + 0.3).project(g.gfx.camera);
      const me = g.player.position.clone().setY(g.player.position.y + 0.9).project(g.gfx.camera);
      const behind = a.z > me.z && Math.abs(a.x - me.x) < 0.09 && Math.abs(a.y - me.y) < 0.35; covered += behind ? 1 : 0; n += 1; }
    return { before: +before.toFixed(3), forced: +forced.toFixed(3), after2s: trace[trace.length - 1], turned: +Math.abs(trace[trace.length - 1] - forced).toFixed(3), trace, coveredShare: +(covered / Math.max(1, n)).toFixed(3), frames: n, lastLook: cam.lastLook }; })()`, 30000);
}
