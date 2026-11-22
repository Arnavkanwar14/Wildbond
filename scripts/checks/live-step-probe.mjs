// Why does stepping out of a locked ring fail in game when the sim says ~70% escape? Starts a live
// fight, waits for a foe ring to lock, holds a real D key 0.25 s later, and records every frame:
// dt, how far the apprentice moved (and the speed the fight saw), the creature's distance from the
// ring centre, the ring radius, and the fight's dodge state. Read-only probe.
//   node scripts/browser.mjs scripts/checks/live-step-probe.mjs "http://localhost:5180/?notitle&live"
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.waitFor('window.wildbond.prologue.active', 60000).catch(() => {});
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(${+(process.env.EGG ?? 0)}); g.debug?.toggle?.(false); })()`);
  await page.waitFor('window.wildbond.party.length > 0', 60000);
  await page.eval(`(() => { const g = window.wildbond; g.sky.hour = 11; g.weatherSystem.force('clear', true); g.sky.refreshEnvironment();
    const x = 150, z = 110; g.player.placeAt(new g.THREE.Vector3(x, g.field.heightAt(x, z), z), Math.PI); g.player.cam.initialised = false; })()`);
  await sleep(9000);
  const out = [];
  for (let k = 0; k < 4; k += 1) {
    const r = await page.eval(`(async () => { const g = window.wildbond; const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      g.live.autoCommand = () => null; g.live.autoParry = () => null;
      if (!g.live.fight || g.live.fight.over || g.modes.name !== 'live') { g.debugLive(); await wait(300); }
      const F = g.live.fight; const key = (c, d) => window.dispatchEvent(new KeyboardEvent(d ? 'keydown' : 'keyup', { code: c }));
      const ring = () => F.threat ? F.threat() : (F.foe.ai.state === 'windup' ? { locked: F.foe.ai.locked, x: F.foe.ai.ring.x, z: F.foe.ai.ring.z, r: F.foe.ai.ring.r, impact: F.foe.ai.impact } : null);
      while (!(ring() && ring().locked) && !F.over) await wait(5);
      if (F.over) return { over: F.over };
      const z0 = ring(); const lockT = F.time; const rows = []; let pressed = false; let lastP = { ...g.player.position }; let lastT = F.time;
      const done = new Promise((res) => {
        const tick = () => {
          const z = ring(); const p = g.player.position; const dtF = F.time - lastT;
          rows.push({ t: +(F.time - lockT).toFixed(3), dt: +dtF.toFixed(4), moved: +Math.hypot(p.x - lastP.x, p.z - lastP.z).toFixed(3), seen: F.prevApprentice ? 1 : 0, dodge: F.dodge ? (F.dodge.on ? 'on' : F.dodge.armed ? 'armed' : 'no') : '?', allyR: +Math.hypot(F.ally.at.x - z0.x, F.ally.at.z - z0.z).toFixed(2), vel: +Math.hypot(g.player.velocity.x, g.player.velocity.z).toFixed(2) });
          lastP = { ...p }; lastT = F.time;
          if (!pressed && F.time - lockT >= 0.25) { key('KeyD', true); pressed = true; }
          if (!z || z !== z0 && !F.threat) { }
          if (F.time - lockT > 1.0 || F.over) { key('KeyD', false); res(); return; }
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
      const before = g.live.log.length; await done; await wait(400);
      return { r: z0.r, leftAtLock: +(z0.impact - lockT).toFixed(2), outcome: g.live.log.slice(before).filter((x) => x === 'hit' || x === 'dodged'), rows };
    })()`, 60000);
    out.push(r);
    await sleep(1500);
  }
  return out;
}
