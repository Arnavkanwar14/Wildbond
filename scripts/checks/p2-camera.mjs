// POLISH2 item 1: the camera. (a) Auto-follow: strafing with D in the open meadow, the camera
// eases round behind him once the mouse is still; with look input every 0.4 s it never turns, and
// with the setting off it never turns. (b) Collision, ray vs sphere, inside one session: walking
// the same Mossglen line, how often the camera is pushed under 2.5 m and how often it ends up
// inside a trunk. (c) Battle camera: ten battles started round the Emberwick square; the line from
// the camera to the arena must keep clear of village props (stall, barrels, lamps, signposts).
//   node scripts/browser.mjs scripts/checks/p2-camera.mjs
const OUT = process.env.WILDBOND_OUT || 'C:/Users/Arnav/AppData/Local/Temp/claude/audit';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLIP = { x: 0, y: 0, width: 1600, height: 755, scale: 0.5 };
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2); g.debug?.toggle?.(false);
    g.sky.hour = 11; g.weatherSystem.force('clear', true); g.sky.refreshEnvironment();
    window.__key = (code, down) => window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code }));
    window.__at = (x, z, yaw) => { const V = g.THREE.Vector3; g.player.placeAt(new V(x, g.field.heightAt(x, z), z), yaw + Math.PI); g.player.cam.yaw = yaw; g.player.cam.pitch = 0.18; g.player.cam.initialised = false; }; })()`);
  await page.waitFor('window.wildbond.party.length > 0', 60000);
  await sleep(1500);
  const meadow = await page.eval(`window.wildbond.field.cfg.zones.find((z) => z.id === 'sunmeadow').centre`);
  // (a) auto-follow, three runs of 3 s holding D from the same spot.
  const strafe = async (mode) => {
    await page.eval(`(() => { const g = window.wildbond; window.__at(${meadow[0]}, ${meadow[1]}, 0.3); g.player.cam.autoFollow = ${mode !== 'off'}; g.player.cam.lastLook = -Infinity; g.player.cam.recentred = 0; })()`);
    await sleep(600);
    await page.eval(`window.__key('KeyD', true)`);
    for (let i = 0; i < 8; i += 1) {
      if (mode === 'input') await page.eval('window.wildbond.player.cam.lastLook = performance.now()');
      await sleep(400);
    }
    await page.eval(`window.__key('KeyD', false)`);
    return +(await page.eval('window.wildbond.player.cam.recentred')).toFixed(2);
  };
  const follow = { on: await strafe('on'), input: await strafe('input'), off: await strafe('off') };
  await page.eval('window.wildbond.player.cam.autoFollow = true');
  // (b) collision: the same Mossglen walk with the single ray, then the sphere.
  // The densest trunk cluster in Mossglen: the tree with the most trees within 7 m.
  const moss = await page.eval(`(() => { const g = window.wildbond; const z = g.field.cfg.zones.find((q) => q.id === 'mossglen').centre;
    const T = g.forest.placements.filter((t) => ['oak', 'pine', 'birch'].includes(t.variant) && Math.hypot(t.x - z[0], t.z - z[1]) < 60);
    let best = T[0], n0 = -1; for (const t of T) { const n = T.filter((u) => Math.hypot(u.x - t.x, u.z - t.z) < 7).length; if (n > n0) { n0 = n; best = t; } }
    return [best.x + 1.2, best.z + 1.2, n0]; })()`);
  const walk = async (radius) => {
    await page.eval(`(async () => { (await import('/data/camera.json')).default.castRadius = ${radius}; })()`);
    await page.eval(`(() => { window.__at(${moss[0]}, ${moss[1]}, 2.2); window.wildbond.player.cam.autoFollow = false; })()`);
    await sleep(800);
    await page.eval(`window.__key('KeyW', true); window.__key('KeyA', true)`);
    const s = { near: 0, inTrunk: 0, n: 0, min: 99 };
    for (let i = 0; i < 50; i += 1) {
      await sleep(120);
      const r = await page.eval(`(() => { const g = window.wildbond; const c = g.gfx.camera.position; const f = g.player.cam.focus;
        const d = c.distanceTo(f); const trunk = g.forest.placements.some((t) => ['oak', 'pine', 'birch'].includes(t.variant) && Math.hypot(c.x - t.x, c.z - t.z) < 0.45 * t.scale);
        return { d, trunk }; })()`);
      s.n += 1; if (r.d < 3.5) s.near += 1; if (r.trunk) s.inTrunk += 1; s.min = Math.min(s.min, +r.d.toFixed(2));
    }
    await page.eval(`window.__key('KeyW', false); window.__key('KeyA', false)`);
    return s;
  };
  const collision = { ray: await walk(0), sphere: await walk(0.25) };
  // 400 camera lines from shoulder height near Mossglen trunks (focus 1-4 m from a trunk, random yaw),
  // ray vs sphere on the same lines: how often each pulls the camera in, and how often the sphere
  // catches a trunk the ray slipped past (the case this is for) - a squeeze everywhere would be the
  // rejected three-ray fan again.
  const grazing = await page.eval(`(() => { const g = window.wildbond, V = g.THREE.Vector3, P = g.physics;
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const z = g.field.cfg.zones.find((q) => q.id === 'mossglen').centre;
    const T = g.forest.placements.filter((t) => ['oak', 'pine', 'birch'].includes(t.variant) && Math.hypot(t.x - z[0], t.z - z[1]) < 70);
    const out = { lines: 0, rayHit: 0, sphereHit: 0, caught: 0 };
    for (let i = 0; i < 400; i += 1) {
      const t = T[Math.floor(rnd() * T.length)], a = rnd() * 6.283, d = 1 + rnd() * 3, yaw = rnd() * 6.283;
      const x = t.x + Math.cos(a) * d, zz = t.z + Math.sin(a) * d; const f = new V(x, g.field.heightAt(x, zz) + 1.5, zz);
      const back = new V(Math.sin(yaw) * Math.cos(0.18), Math.sin(0.18), Math.cos(yaw) * Math.cos(0.18));
      const r = P.ray(f, back, 4.75), s = P.sphereCast(f, back, 4.75, 0.25);
      out.lines += 1; if (r) out.rayHit += 1; if (s) out.sphereHit += 1;
      if (s && (!r || r.distance - s.distance > 0.5)) out.caught += 1;
    }
    return out; })()`);
  await page.eval('window.wildbond.player.cam.autoFollow = true');
  await page.eval(`(async () => { (await import('/data/camera.json')).default.castRadius = 0.25; })()`);
  // (c) battle camera round the square.
  const square = await page.eval(`(() => { const p = window.wildbond.restSpots.find((s) => s.kind !== 'waystone'); return [p.x, p.z]; })()`);
  const battles = [];
  for (let k = 0; k < 10; k += 1) {
    const a = (k / 10) * Math.PI * 2, rad = 6 + (k % 3) * 3;
    const x = square[0] + Math.cos(a) * rad, z = square[1] + Math.sin(a) * rad;
    await page.eval(`(() => { const g = window.wildbond; window.__at(${x}, ${z}, ${a}); g.battle.autoGrade = 'resonant'; g.battle.autoChoose = (o) => ({ kind: 'flee' }); })()`);
    await sleep(300);
    await page.eval(`window.wildbond.debugBattle('thistlewisp', 3)`);
    await page.waitFor(`window.wildbond.battle.arena.spots`, 20000).catch(() => {});
    await sleep(900);
    const r = await page.eval(`(() => { const g = window.wildbond; const A = g.battle.arena; const L = A.base, look = A.look;
      const kinds = ['clutter', 'fence', 'lamp', 'hearth', 'signpost', 'waystone', 'brazier', 'column'];
      let worst = 99, by = null;
      for (const o of g.placed.filter((o) => kinds.includes(o.kind))) {
        const [cx, cz] = o.points[0]; const rr = Math.max(...o.points.map(([px, pz]) => Math.hypot(px - cx, pz - cz)));
        for (let t = 0; t <= 1; t += 0.05) { const px = L.x + (look.x - L.x) * t, pz = L.z + (look.z - L.z) * t; const d = Math.hypot(px - cx, pz - cz) - rr; if (d < worst) { worst = d; by = o.id; } }
      }
      return { worst: +worst.toFixed(2), by }; })()`);
    if (k === 0 || k === 5) await page.shot(`${OUT}/p2-camera-battle-${k}.png`, CLIP);
    battles.push(r);
    await page.waitFor(`window.wildbond.modes.name === 'explore'`, 30000).catch(() => {});
    await sleep(500);
  }
  const pass = Math.abs(follow.on) > 0.5 && follow.input === 0 && follow.off === 0
    && collision.sphere.near <= collision.ray.near + 5 && grazing.caught > 0 && grazing.sphereHit - grazing.rayHit <= grazing.caught
    && battles.every((b) => b.worst > 0.3);
  return { pass, follow, cluster: moss[2], collision, grazing, battles, errors: page.console.filter((l) => /error/i.test(l)).slice(0, 5) };
}
