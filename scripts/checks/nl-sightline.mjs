// NEXT-LEVEL plan, track 4b: can the player SEE where the game is going?
// 1. Terrain line of sight from the spawn, the hearth, each road junction and each waystone to the
//    Sealed Shrine's pillars and to each gate (the original evidence table).
// 2. The shrine beacon (G2, src/world/beacon.js): its on-screen height from the spawn, the Sunmeadow
//    crossroads and the Silverrun waystone (>= 60 px of lit, unhidden pillar at 1600x755), one band
//    fewer per gate flag, shader program counts before and after ten seconds of play (equal), shots
//    from the spawn at 11:00, 18.3 and 23:00, and its GPU cost per beacon, measured
//    on 20 stacked copies shown/hidden frame by frame inside this one session (<= +0.3 ms).
// The Silverrun view stands 8 m off the waystone ([-30,-8]): beside the stone itself the follow
// camera is squeezed up over it and looks at the ground.
//   node scripts/browser.mjs scripts/checks/nl-sightline.mjs      (WILDBOND_NO_COST=1 skips the timing)
const OUT = process.env.WILDBOND_OUT || 'C:/Users/Arnav/AppData/Local/Temp/claude/audit';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLIP = { x: 0, y: 0, width: 1600, height: 755, scale: 0.75 };
const SHRINE = [116, -192];
const MIN_PX = 60;
const MAX_MS = 0.3;
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(0); g.debug?.toggle?.(false);
    g.sky.hour = 11; g.weatherSystem.force('clear', true); g.sky.refreshEnvironment();
    window.__programs = () => { const p = g.gfx.renderer._pipelines.programs; return { vertex: p.vertex.size, fragment: p.fragment.size }; };
    // Stands the apprentice at (x, z) with the follow camera looking at the shrine.
    window.__face = (x, z, hour) => { const T = [${SHRINE}]; const f = Math.atan2(x - T[0], z - T[1]);
      if (hour !== undefined) { g.sky.hour = hour; g.sky.refreshEnvironment(); } g.weatherSystem.force('clear', true);
      g.player.placeAt(new g.THREE.Vector3(x, g.field.heightAt(x, z), z), f + Math.PI); g.player.cam.yaw = f; g.player.cam.initialised = false;
      g.gfx.grade.snap(g.field.zoneAt(x, z)?.id ?? null); };
    // The beacon on screen: the whole quad, its lit span (inside the base and top fades), and how
    // much of that span is inside the view and not behind terrain.
    window.__beacon = async () => { const b = g.landmarks.beacon; const c = g.gfx.camera; c.updateMatrixWorld(); const F = (await import('/data/landmarks.json')).default.shrine.beacon.fade;
      const sy = (h) => { const q = b.base.clone(); q.y += h; q.project(c); return [(q.x + 1) / 2 * innerWidth, (1 - q.y) / 2 * innerHeight, q.z]; };
      const lo = b.height * F.base, hi = b.height * (1 - F.top / 2); const N = 80; let ok = 0;
      for (let i = 0; i < N; i += 1) { const h = lo + (hi - lo) * (i + 0.5) / N; const s = sy(h); if (s[2] > 1 || s[1] < 0 || s[1] > innerHeight || s[0] < 0 || s[0] > innerWidth) continue;
        const p = b.base.clone(); p.y += h; const d = p.distanceTo(c.position); let clear = true;
        for (let m = 3; m < d - 3 && clear; m += 3) { const q = c.position.clone().lerp(p, m / d); if (g.field.heightAt(q.x, q.z) > q.y) clear = false; }
        if (clear) ok += 1; }
      const litPx = Math.abs(sy(hi)[1] - sy(lo)[1]);
      return { metres: Math.round(Math.hypot(c.position.x - b.base.x, c.position.z - b.base.z)), fullPx: Math.round(Math.abs(sy(b.height)[1] - sy(0)[1])), litPx: Math.round(litPx), visiblePx: Math.round(litPx * ok / N), view: [innerWidth, innerHeight] }; };
  })()`);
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

  // (a) On-screen height from three places, with a shot of each at 11:00.
  const shots = [];
  const heights = {};
  for (const [name, x, z] of [['spawn', 18, 168], ['crossroads', 114, 64], ['silverrun', -30, -8]]) {
    await page.eval(`window.__face(${x}, ${z}, 11)`);
    await sleep(3000);
    heights[name] = await page.eval('window.__beacon()');
    const f = `${OUT}/nl-sight-${name}.png`; await page.shot(f, CLIP); shots.push(f);
  }

  // (c) Programs before ten seconds of play; (b) runs inside those ten seconds.
  await page.eval('window.__face(18, 168, 11)');
  await sleep(1500);
  const before = await page.eval('window.__programs()');
  // (b) One band fewer per gate flag, then the calm glow. Flags are put back afterwards.
  const bands = await page.eval(`(async () => { const g = window.wildbond; const b = g.landmarks.beacon; const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const keep = { gates: g.flags.gates, calm: g.flags.guardianCalmed }; const out = []; const read = async () => { await wait(1200); return { lit: b.state.lit, shown: +b.uniforms.lit.value.toFixed(2), calm: +b.uniforms.calm.value.toFixed(2) }; };
    g.flags.gates = {}; out.push(await read());
    for (const id of ['brambles', 'boulders', 'gustbridge']) { g.flags.gates = { ...g.flags.gates, [id]: true }; out.push({ opened: id, ...(await read()) }); }
    g.flags.guardianCalmed = true; await wait(1800); out.push({ calmed: true, ...(await read()) });
    g.flags.gates = keep.gates; if (keep.calm) g.flags.guardianCalmed = keep.calm; else delete g.flags.guardianCalmed; await wait(1500);
    return out; })()`, 60000);
  // A band out and the calm glow, for the eye.
  await page.eval(`(() => { const g = window.wildbond; window.__keep = { gates: g.flags.gates, calm: g.flags.guardianCalmed }; g.flags.gates = { brambles: true }; })()`);
  await sleep(3500);
  shots.push(await page.shot(`${OUT}/nl-beacon-two-bands.png`, CLIP));
  await page.eval(`(() => { const g = window.wildbond; g.flags.gates = { brambles: true, boulders: true, gustbridge: true }; g.flags.guardianCalmed = true; })()`);
  await sleep(3500);
  shots.push(await page.shot(`${OUT}/nl-beacon-calm.png`, CLIP));
  await page.eval(`(() => { const g = window.wildbond; g.flags.gates = window.__keep.gates; if (window.__keep.calm) g.flags.guardianCalmed = true; else delete g.flags.guardianCalmed; })()`);
  await sleep(2500);
  const after = await page.eval('window.__programs()');

  // (d) From the spawn at noon, dusk and night.
  for (const [tag, hour] of [['1100', 11], ['1830', 18.3], ['2300', 23]]) {
    await page.eval(`window.__face(18, 168, ${hour})`);
    await sleep(3500);
    shots.push(await page.shot(`${OUT}/nl-beacon-spawn-${tag}.png`, CLIP));
  }
  // Up close: from the shrine approach, and from where the guardian battle stands the apprentice.
  for (const [tag, z] of [['approach', -160], ['dais', -178]]) {
    await page.eval(`window.__face(116, ${z}, 11)`);
    await sleep(3000);
    shots.push(await page.shot(`${OUT}/nl-beacon-shrine-${tag}.png`, CLIP));
  }
  const afterHours = await page.eval('window.__programs()');

  // GPU cost. One quad is far below this laptop's frame noise (single runs swing +-7 ms as the GPU
  // clock moves), so the cost step stacks COPIES beacon copies on the beacon (same geometry and
  // material: no new shader program; stacked = worst-case overdraw), alternates all-shown / all-hidden
  // frame by frame with the loop stopped (game.bench waits for the GPU queue), and divides the
  // difference by COPIES. Three runs per spot, median. The audit's spots, plus the two views the
  // beacon fills most. The copies are removed afterwards.
  const COPIES = 20;
  const spots = {
    village: [30, 165, Math.PI * 0.8, 11], sunmeadow: [150, 110, Math.PI, 11], mossglen: [-130, 80, -Math.PI * 0.6, 11],
    silverrun: [-50, -40, Math.PI * 0.9, 11], cinder: [70, -60, Math.PI * 0.75, 16.5], dusk: [30, 165, Math.PI * 0.8, 18.3],
    spawnFacing: [18, 168, null, 11], shrineApproach: [116, -160, null, 11],
  };
  const cost = {};
  for (const [k, [x, z, f, hour]] of Object.entries(process.env.WILDBOND_NO_COST ? {} : spots)) {
    if (f === null) await page.eval(`window.__face(${x}, ${z}, ${hour})`);
    else await page.eval(`(() => { const g = window.wildbond; g.sky.hour = ${hour}; g.weatherSystem.force('clear', true); g.sky.refreshEnvironment(); g.player.placeAt(new g.THREE.Vector3(${x}, g.field.heightAt(${x}, ${z}), ${z}), ${f}); g.player.cam.initialised = false; })()`);
    await sleep(2500);
    cost[k] = await page.eval(`(async () => { const g = window.wildbond; const m = g.landmarks.beacon.mesh; const N = ${COPIES};
      const all = [m]; for (let c = 1; c < N; c += 1) { const q = m.clone(); q.onBeforeRender = () => {}; m.parent.add(q); all.push(q); }
      const show = (v) => { for (const q of all) q.visible = v; };
      g.loop.stop(); await g.bench(12);
      const med = (a) => [...a].sort((p, q) => p - q)[a.length >> 1]; const runs = [];
      for (let r = 0; r < 3; r += 1) { const on = [], off = []; for (let i = 0; i < 200; i += 1) { show(i % 2 === 1); (i % 2 ? on : off).push((await g.bench(1)).frameMedianMs); }
        runs.push(+((med(on) - med(off)) / N).toFixed(3)); }
      for (const q of all.slice(1)) q.removeFromParent(); m.visible = true; g.loop.start();
      return { deltaMs: [...runs].sort((p, q) => p - q)[1], runs, copies: N }; })()`, 300000);
  }

  const afterCost = await page.eval('window.__programs()');   // the stacked copies share the pipeline
  const worst = Math.max(...Object.values(cost).map((c) => c.deltaMs));
  const pass = {
    height: Object.values(heights).every((h) => h.visiblePx >= MIN_PX),
    bands: bands[0].lit === 3 && bands[1].lit === 2 && bands[2].lit === 1 && bands[3].lit === 0 && bands[4].calm > 0.9,
    programs: before.vertex === after.vertex && before.fragment === after.fragment,
    cost: worst <= MAX_MS,
  };
  return { pass: Object.values(pass).every(Boolean), checks: pass, heights, bands, programs: { before, after, afterHours, afterCost }, cost, worstDeltaMs: worst, shots, ...table,
    errors: page.console.filter((l) => /error/i.test(l)).slice(0, 5) };
}
