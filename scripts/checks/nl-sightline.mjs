// NEXT-LEVEL plan, track 4b evidence (read-only): can the player SEE where the game is going?
// From the spawn, the hearth, each road junction and each waystone: is the terrain line of sight to
// the Sealed Shrine's pillars (and to each gate) clear, and how far is it? Two follow-camera shots
// facing the shrine, from the spawn and the Sunmeadow crossroads.
//   node scripts/browser.mjs scripts/checks/nl-sightline.mjs
const OUT = process.env.WILDBOND_OUT || 'C:/Users/Arnav/AppData/Local/Temp/claude/audit';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLIP = { x: 0, y: 0, width: 1600, height: 755, scale: 0.75 };
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(0); g.debug?.toggle?.(false);
    g.sky.hour = 11; g.weatherSystem.force('clear', true); g.sky.refreshEnvironment(); })()`);
  await page.waitFor('window.wildbond.party.length > 0', 60000);
  await sleep(1500);
  const table = await page.eval(`(async () => { const g = window.wildbond; const H = (await import('/data/hearthvale.json')).default; const L = (await import('/data/landmarks.json')).default;
    const h = (x, z) => g.field.heightAt(x, z);
    const from = { spawn: H.spawn, hearth: H.plazas[0].centre, crossroads: [114, 64] };
    for (const w of L.waystones.list) from['waystone ' + w.id] = w.at;
    const to = { shrine: [...L.shrine.at, L.shrine.pillarHeight] };
    for (const gate of H.gates) to[gate.id] = [...gate.position, 2];
    // Terrain-only line of sight: eye 1.6 m up, target its own height up, sampled every 2 m.
    const los = (a, b, up) => { const y0 = h(a[0], a[1]) + 1.6, y1 = h(b[0], b[1]) + up; const d = Math.hypot(b[0] - a[0], b[1] - a[1]); let worst = Infinity, at = 0;
      for (let s = 4; s < d - 4; s += 2) { const t = s / d, x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t; const clear = y0 + (y1 - y0) * t - h(x, z); if (clear < worst) { worst = clear; at = Math.round(s); } }
      return { m: Math.round(d), clear: worst > 0, margin: +worst.toFixed(1), blockedAt: worst > 0 ? null : at }; };
    const out = {}; for (const [fk, a] of Object.entries(from)) { out[fk] = {}; for (const [tk, b] of Object.entries(to)) out[fk][tk] = los(a, b, b[2]); }
    return { out, fogDensity: g.gfx.scene.fog?.density ?? null, fogFar: g.gfx.scene.fog?.far ?? null, cameraFar: g.gfx.camera.far }; })()`);
  const shots = [];
  for (const [name, x, z] of [['spawn', 18, 168], ['crossroads', 114, 64]]) {
    await page.eval(`(() => { const g = window.wildbond; const T = [116, -192]; const f = Math.atan2(${x} - T[0], ${z} - T[1]);
      g.player.placeAt(new g.THREE.Vector3(${x}, g.field.heightAt(${x}, ${z}), ${z}), f + Math.PI); g.player.cam.yaw = f; g.player.cam.initialised = false; })()`);
    await sleep(3000);
    const f = `${OUT}/nl-sight-${name}.png`; await page.shot(f, CLIP); shots.push(f);
  }
  return { ...table, shots, errors: page.console.filter((l) => /error/i.test(l)).slice(0, 5) };
}
