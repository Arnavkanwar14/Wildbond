// POLISH2 investigation (docs/POLISH2-PLAN.md): reproduces the reported issues with numbers and
// shots - every house door (porch post), walking into the Bramble Gate with a fire creature,
// wading across the river, the Seal Card ring's on-screen timing, the battle UI, the dialogue
// box and close-ups of each villager next to the apprentice.
//   node scripts/browser.mjs scripts/checks/polish2-probe.mjs
const OUT = process.env.WILDBOND_OUT || 'C:/Users/Arnav/AppData/Local/Temp/claude/audit';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLIP = { x: 0, y: 0, width: 1600, height: 755, scale: 0.5 };
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(0); g.debug?.toggle?.(false);
    g.sky.hour = 11; g.weatherSystem.force('clear', true); g.sky.refreshEnvironment();
    window.__key = (code, down) => window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code }));
    window.__face = (x, z, tx, tz) => { const V = g.THREE.Vector3; g.player.placeAt(new V(x, g.field.heightAt(x, z), z), Math.atan2(tx - x, tz - z));
      g.player.cam.yaw = Math.atan2(x - tx, z - tz); g.player.cam.initialised = false; g.gfx.grade.snap(g.field.zoneAt(x, z)?.id ?? null); }; })()`);
  await page.waitFor('window.wildbond.party.length > 0', 60000);
  await sleep(2000);
  const out = {};

  // 1. Doors: a fixed camera 5 m in front of every house's door.
  out.doors = [];
  const houses = await page.eval('window.wildbond.village.footprints');
  for (const h of houses) {
    const fx = Math.sin(h.yaw), fz = Math.cos(h.yaw);   // local +Z (the door side) in world
    const dx = h.x + fx * (h.hd + 5), dz = h.z + fz * (h.hd + 5);
    await page.eval(`(() => { const g = window.wildbond; const V = g.THREE.Vector3; g.player.placeAt(new V(${h.x + fx * (h.hd + 9)}, g.field.heightAt(${h.x + fx * (h.hd + 9)}, ${h.z + fz * (h.hd + 9)}), ${h.z + fz * (h.hd + 9)}), 0);
      g.player.cameraLocked = true; const c = g.gfx.camera; const y = g.field.heightAt(${h.x}, ${h.z});
      c.position.set(${dx}, y + 1.8, ${dz}); c.lookAt(${h.x + fx * h.hd}, y + 1.2, ${h.z + fz * h.hd}); })()`);
    await sleep(1200);
    const file = `${OUT}/p2-door-${h.id}.png`;
    await page.shot(file, CLIP);
    out.doors.push(file);
  }
  await page.eval('window.wildbond.player.cameraLocked = false');

  // 2. Bramble Gate: Cinderlet (fire) in the party, walk west along the road into the wall.
  await page.eval(`window.__face(-46, 56.5, -70, 60)`);
  await sleep(800);
  await page.eval(`window.__key('KeyW', true)`);
  out.bramble = [];
  for (let i = 0; i < 16; i += 1) {
    await sleep(500);
    out.bramble.push(await page.eval(`(() => { const g = window.wildbond; const p = g.player.position; const pr = document.querySelector('#ui > .prompt') || [...document.querySelectorAll('#ui > div')].find((d) => /E ·/.test(d.textContent));
      const t = document.querySelector('#ui .interact-prompt, #ui > .prompt');
      return { x: +p.x.toFixed(1), z: +p.z.toFixed(1), d: +Math.hypot(p.x + 70, p.z - 60).toFixed(1), near: g.gates.near(p)?.text ?? null }; })()`));
  }
  await page.eval(`window.__key('KeyW', false)`);
  await sleep(400);
  await page.shot(`${OUT}/p2-bramble-walk.png`, CLIP);
  out.brambleParty = await page.eval(`window.wildbond.party.map((m) => [m.speciesId, window.wildbond.roster.species(m.speciesId).type, m.hp])`);
  out.brambleRadius = await page.eval(`(async () => (await import('/data/gates.json')).default.radius)().catch(() => null)`).catch(() => null);
  // The same walk aimed 4.5 m off the road's centre line, toward the wall's end.
  await page.eval(`window.__face(-46, 61.5, -70, 65)`);
  await sleep(600);
  await page.eval(`window.__key('KeyW', true)`);
  await sleep(7000);
  await page.eval(`window.__key('KeyW', false)`);
  out.brambleSide = await page.eval(`(() => { const g = window.wildbond; const p = g.player.position; return { x: +p.x.toFixed(1), z: +p.z.toFixed(1), d: +Math.hypot(p.x + 70, p.z - 60).toFixed(1), near: g.gates.near(p)?.text ?? null, pastWall: p.x < -71 }; })()`);
  await page.shot(`${OUT}/p2-bramble-side.png`, CLIP);

  // 3. Water: walk straight across the river at Silverrun, sampling depth under the apprentice.
  const cross = await page.eval(`(() => { const g = window.wildbond; const r = g.field.cfg.river.points; const a = r[5], b = r[6];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]); const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2; const nx = -(b[1] - a[1]) / len, nz = (b[0] - a[0]) / len;
    return { from: [mx - nx * 14, mz - nz * 14], to: [mx + nx * 14, mz + nz * 14], mid: [mx, mz] }; })()`);
  await page.eval(`window.__face(${cross.from[0]}, ${cross.from[1]}, ${cross.to[0]}, ${cross.to[1]})`);
  await sleep(800);
  await page.eval(`window.__key('KeyW', true)`);
  out.water = [];
  for (let i = 0; i < 14; i += 1) {
    await sleep(350);
    // Depth from the companion's own water test (river surface minus ground under the point).
    out.water.push(await page.eval(`(() => { const g = window.wildbond; const p = g.player.position; const v = g.player.velocity;
      return { x: +p.x.toFixed(1), z: +p.z.toFixed(1), depth: +g.companion.wade(p.x, p.z).toFixed(2), speed: +Math.hypot(v.x, v.z).toFixed(2) }; })()`));
    if (i === 6) await page.shot(`${OUT}/p2-water-mid.png`, CLIP);
  }
  await page.eval(`window.__key('KeyW', false)`);

  // 4. Dialogue: Marra's lines through the real dialogue box.
  await page.eval(`(() => { const g = window.wildbond; const v = g.villagers.list.find((n) => n.spec.id === 'innkeeper'); const [x, z] = v.spec.at;
    window.__face(x + 2.2, z + 2.2, x, z); })()`);
  await sleep(1500);
  await page.eval(`(() => { const g = window.wildbond; const v = g.villagers.list.find((n) => n.spec.id === 'innkeeper'); g.dialogue.open(v.spec.name, v.spec.lines, 'E · next'); })()`);
  await sleep(500);
  await page.shot(`${OUT}/p2-dialogue.png`, CLIP);
  await page.eval(`(() => { const g = window.wildbond; g.dialogue.active = false; g.dialogue.el.hidden = true; g.player.frozen = false; })()`);

  // 5. Villagers next to the apprentice: a close fixed camera on each.
  out.villagers = [];
  for (const id of ['innkeeper', 'miller', 'trader']) {
    await page.eval(`(() => { const g = window.wildbond; const v = g.villagers.list.find((n) => n.spec.id === '${id}'); const o = v.built.group.position;
      const yaw = v.built.group.rotation.y; const fx = Math.sin(yaw), fz = Math.cos(yaw);
      g.player.placeAt(new g.THREE.Vector3(o.x + fx * 1.4 + fz * 1.1, o.y, o.z + fz * 1.4 - fx * 1.1), yaw + Math.PI);
      g.player.cameraLocked = true; const c = g.gfx.camera; c.position.set(o.x + fx * 3.6, o.y + 1.3, o.z + fz * 3.6); c.lookAt(o.x + fx * 0.6, o.y + 0.75, o.z + fz * 0.6); })()`);
    await sleep(1200);
    const file = `${OUT}/p2-villager-${id}.png`;
    await page.shot(file, CLIP);
    out.villagers.push(file);
  }
  await page.eval('window.wildbond.player.cameraLocked = false');

  // 6. Battle: the UI at the menu, then a Seal Card throw with the ring's visible time measured.
  await page.eval(`(() => { const g = window.wildbond; g.battle.autoChoose = null; g.battle.autoGrade = null; g.debugBattle('thistlewisp', 3); })()`);
  await sleep(5500);
  await page.shot(`${OUT}/p2-battle-menu.png`, CLIP);
  out.battleText = await page.eval(`document.querySelector('.battle')?.innerText?.slice(0, 900) ?? null`);
  await page.eval(`(() => { const ring = document.querySelector('.bt-ring'); window.__ring = []; const t0 = performance.now();
    new MutationObserver(() => window.__ring.push([Math.round(performance.now() - t0), ring.hidden])).observe(ring, { attributes: true, attributeFilter: ['hidden'] });
    window.__key('KeyQ', true); setTimeout(() => window.__key('KeyQ', false), 60); })()`);
  await page.waitFor('window.__ring.some((r) => r[1] === false)', 15000).catch(() => {});
  await sleep(250);
  await page.shot(`${OUT}/p2-seal-ring.png`, CLIP);
  await sleep(2500);
  out.sealRing = await page.eval('window.__ring');
  out.sealLog = await page.eval('window.wildbond.battle.log?.slice(-12)');
  return out;
}
