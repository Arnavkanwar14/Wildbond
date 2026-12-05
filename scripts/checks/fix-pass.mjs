// UPGRADE-PLAN fix pass (2026-12-05), in game: the day clock and weather hold under the pause menu;
// a jump landing squashes him and puffs dust (no new shader programs); jump buffer fires a press made
// just before touchdown; gamepad prompts follow the last device; a damaged slot is listed as damaged,
// not empty; a failed write tells the player; a lost GPU device saves and shows a reload screen.
//   node scripts/browser.mjs scripts/checks/fix-pass.mjs
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.waitFor('window.wildbond.prologue.active', 60000).catch(() => {});
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(0); })()`);
  await page.waitFor('window.wildbond.party.length > 0', 60000);
  await sleep(3000);
  const programs = () => page.eval(`(() => { const p = window.wildbond.gfx.renderer._pipelines?.programs; return p ? { v: p.vertex.size, f: p.fragment.size } : null; })()`);
  const programs0 = await programs();
  const out = {};

  // 1. Pause holds the clock.
  out.pause = await page.eval(`(async () => { const g = window.wildbond; const h0 = g.sky.hour; g.screens.pause();
    await new Promise((r) => setTimeout(r, 3000)); const h1 = g.sky.hour; g.screens.show(null);
    await new Promise((r) => setTimeout(r, 3000)); return { held: h1 === h0, runsAfter: g.sky.hour !== h1 }; })()`);

  // 2. Landing: jump on open ground, then a press 0.08 s before touchdown must jump again (buffer).
  await page.eval(`(() => { const g = window.wildbond; const x = 40, z = 40; g.player.placeAt(new g.THREE.Vector3(x, g.field.heightAt(x, z), z), 0); })()`);
  await sleep(800);
  out.land = await page.eval(`(async () => { const g = window.wildbond; const P = g.player; const b = P.body; const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const tap = async () => { g.input.press('Space'); await wait(40); g.input.release('Space'); };
    const l0 = P.landings ?? 0; let maxSq = 0;
    const t = setInterval(() => { maxSq = Math.max(maxSq, 1 - P.rig.group.scale.y / (P.baseScale ?? P.rig.group.scale.y)); }, 10);
    await tap(); await wait(1400);
    const first = (P.landings ?? 0) - l0;
    // Buffer: press while falling, shortly before the ground.
    await tap(); let rose = false;
    for (let i = 0; i < 200 && !(b.velocityY < 0 && P.position.y - g.field.heightAt(P.position.x, P.position.z) < 0.35); i += 1) await wait(5);
    g.input.press('Space'); await wait(30); g.input.release('Space');
    for (let i = 0; i < 60; i += 1) { await wait(10); if (b.velocityY > 3) { rose = true; break; } }
    await wait(1500); clearInterval(t);
    return { landings: first, squash: +maxSq.toFixed(3), bufferedJump: rose }; })()`);

  // 3. Prompts follow the last device.
  out.prompts = await page.eval(`(async () => { const g = window.wildbond; const { keyFor } = await import('/src/ui/battleHelp.js');
    g.input.lastDevice = 'gamepad'; const pad = keyFor(g.input, 'seal'); g.input.lastDevice = 'keyboard'; const kb = keyFor(g.input, 'seal');
    return { pad, kb }; })()`);

  // 4. Saves: damaged slot listed as damaged; a failed write is reported.
  out.saves = await page.eval(`(async () => { const g = window.wildbond; const S = await import('/src/game/save.js');
    localStorage.setItem('wildbond.save.3', '{"version": 1, "par');
    const st = S.listSaves().find((s) => s.slot === 3).status; const label = g.screens.slotLabel(3, null, st);
    localStorage.removeItem('wildbond.save.3');
    const real = Storage.prototype.setItem; Storage.prototype.setItem = function () { throw new Error('QuotaExceededError'); };
    let ok; try { ok = g.save(); } finally { Storage.prototype.setItem = real; }
    const notice = document.querySelector('.notice')?.textContent;
    return { status: st, label, writeOk: ok, notice }; })()`);

  const programs1 = await programs();

  // 5. Device lost (simulated event): saves at a safe moment, stops the loop, shows Reload.
  out.lost = await page.eval(`(async () => { const g = window.wildbond; const k = 'wildbond.save.' + (localStorage.getItem('wildbond.slot') || 1);
    const before = JSON.parse(localStorage.getItem(k) || '{}').savedAt; await new Promise((r) => setTimeout(r, 20));
    window.dispatchEvent(new CustomEvent('wildbond:gpulost', { detail: { message: 'check' } }));
    await new Promise((r) => setTimeout(r, 300));
    const el = document.getElementById('boot');
    return { overlay: !!el && !el.classList.contains('gone'), text: el?.querySelector('p')?.textContent, button: !!el?.querySelector('.gpu-reload'),
      loopStopped: g.loop.running === false, saved: JSON.parse(localStorage.getItem(k) || '{}').savedAt !== before }; })()`);

  const pass = out.pause.held && out.pause.runsAfter && out.land.landings >= 1 && out.land.squash > 0.03 && out.land.bufferedJump
    && out.prompts.pad === 'X' && out.prompts.kb === 'Q' && out.saves.status === 'damaged' && /Damaged/.test(out.saves.label)
    && out.saves.writeOk === false && /Could not save/.test(out.saves.notice ?? '')
    && out.lost.overlay && out.lost.button && out.lost.loopStopped && out.lost.saved
    && JSON.stringify(programs0) === JSON.stringify(programs1);
  return { pass, programs0, programs1, ...out };
}
