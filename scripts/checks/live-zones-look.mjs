// The live fight's ground telegraphs (src/battle/liveFx.js), judged by eye: screenshots, no thresholds.
// 1. A synthetic board in the meadow at noon (and once at dusk): one zone of every shape (circle, cone,
//    strip, bolt) in a row ahead of the follow camera, in every state the player must read -
//    parryable / unparryable x tracking / just locked (the pulse) / about to land, your creature's
//    own zone and a Surge zone. ZoneFx.update() is called straight from the check in explore mode.
// 2. Real fights (debugLive) against the foes whose signature attacks throw several zones at once,
//    with shots while their zones follow, just after the lock, and close to impact.
// Programs are read after boot and again at the end: they must not change.
//   node scripts/browser.mjs scripts/checks/live-zones-look.mjs "http://localhost:5180/?notitle&live"
// SKIP_FIGHTS=1 shoots the board only; FOES="bramblehog:territorial,cragmaw" picks the fights.
const OUT = process.env.WILDBOND_OUT || 'C:/Users/Arnav/AppData/Local/Temp/claude/audit';
const TAG = process.env.TAG || 'new';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLIP = { x: 0, y: 0, width: 1600, height: 755, scale: 0.75 };
const FOES = (process.env.FOES || 'bramblehog:territorial,thistlewisp:skittish,emberfly,rillfin,pebblehorn:docile,hollowmoth,cragmaw')
  .split(',').map((s) => s.split(':'));

export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.waitFor('window.wildbond.prologue.active', 60000).catch(() => {});
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(${+(process.env.EGG ?? 0)}); g.debug?.toggle?.(false); })()`);
  await page.waitFor('window.wildbond.party.length > 0', 60000);
  await page.eval(`(async () => { const g = window.wildbond; g.sky.hour = 11; g.weatherSystem.force('clear', true); g.sky.refreshEnvironment();
    const x = 150, z = 110; g.player.placeAt(new g.THREE.Vector3(x, g.field.heightAt(x, z), z), Math.PI); g.player.cam.initialised = false;
    window.__programs = () => { const p = g.gfx.renderer._pipelines.programs; return { vertex: p.vertex.size, fragment: p.fragment.size }; };
    const live = (await import('/data/live.json')).default; const { stage } = await import('/src/battle/data.js');
    // liveMode.js's colour callback, verbatim.
    window.__colour = (z) => z.owner !== 'foe' ? stage.typeColors[z.type] ?? live.ringColors.tracking
      : z.parryable && -z.left >= live.parry.resonant[0] ? live.ringColors.window : z.locked ? live.ringColors.closing : live.ringColors.tracking;
    window.__lockBefore = live.foeAi.lockBefore; })()`);
  await sleep(3000);
  const before = await page.eval('window.__programs()');
  const shots = [];
  const shot = async (n) => { const f = `${OUT}/zones-${TAG}-${n}.png`; await page.shot(f, CLIP); shots.push(f); };

  // --- 1. the board -------------------------------------------------------------------------------
  await page.eval('(() => { const c = window.wildbond.player.cam; c.pitch = 0.62; c.distance = 8.5; })()'); await sleep(900);
  // A row across the view, 9 m ahead of the camera: circle, cone, strip, bolt. dir points away from the camera.
  await page.eval(`(() => { const g = window.wildbond; g.player.frozen = true;
    const c = g.gfx.camera; const f = new g.THREE.Vector3(); c.getWorldDirection(f); f.y = 0; f.normalize();
    const rt = { x: -f.z, z: f.x }; const p = g.player.position; const ahead = (d, s) => ({ x: p.x + f.x * d + rt.x * s, z: p.z + f.z * d + rt.z * s });
    const yaw = Math.atan2(f.x, f.z);
    const mid = ahead(6, 0); g.grass.setClearing(mid.x, mid.z, 14, 0);
    window.__board = (st) => {
      const base = { owner: st.owner ?? 'foe', type: 'grass', locked: !!st.locked, left: st.left, of: st.of, parryable: !!st.parryable, surge: !!st.surge, targets: ['ally'] };
      const a = ahead(7.5, -5.2), b = ahead(4.4, -1.9), s = ahead(3.6, 1.6), o = ahead(7.2, 4.9);
      return [
        { ...base, id: st.id + 1, shape: 'circle', x: a.x, z: a.z, r: 1.7 },
        { ...base, id: st.id + 2, shape: 'cone', x: b.x, z: b.z, r: 3.2, angle: 1.25, dir: yaw },
        { ...base, id: st.id + 3, shape: 'strip', x: s.x, z: s.z, dir: yaw, length: 5.5, width: 1.5 },
        { ...base, id: st.id + 4, shape: 'bolt', x: o.x, z: o.z, r: 0.55, dir: yaw - 1.2 },
      ];
    };
    window.__show = (st) => { const L = g.live; if (st.lockFrom !== undefined) L.zoneFx.update(window.__board({ ...st, left: st.lockFrom }), window.__colour);
      L.zoneFx.update(window.__board(st), window.__colour); };
  })()`);
  const lb = await page.eval('window.__lockBefore');
  const states = [
    { name: 'parry-track', id: 100, parryable: true, left: 1.1, of: 1.7 },
    { name: 'parry-lock', id: 200, parryable: true, locked: true, lockFrom: lb, left: lb - 0.07, of: 1.7 },
    { name: 'parry-late', id: 300, parryable: true, locked: true, lockFrom: lb, left: 0.18, of: 1.7 },
    { name: 'unparry-track', id: 400, parryable: false, left: 1.1, of: 1.7 },
    { name: 'unparry-lock', id: 500, parryable: false, locked: true, lockFrom: lb, left: lb - 0.07, of: 1.7 },
    { name: 'unparry-late', id: 600, parryable: false, locked: true, lockFrom: lb, left: 0.18, of: 1.7 },
    { name: 'ally', id: 700, owner: 'ally', left: 0.6, of: 1.2 },
    { name: 'ally-surge', id: 800, owner: 'ally', surge: true, left: 0.6, of: 1.2 },
  ];
  for (const st of states) {
    await page.eval(`window.__show(${JSON.stringify(st)})`);
    await sleep(700); await shot(`noon-${st.name}`);
  }
  // Multi-zone patterns as foes.js throws them (live-foes.json): a ripple (3 nested rings, staggered),
  // a cross (two centred lanes, the second 0.3 s later) and a fan (3 bolts with aim points).
  await page.eval(`(() => { const g = window.wildbond; const c = g.gfx.camera; const f = new g.THREE.Vector3(); c.getWorldDirection(f); f.y = 0; f.normalize();
    const rt = { x: -f.z, z: f.x }; const p = g.player.position; const ahead = (d, s) => ({ x: p.x + f.x * d + rt.x * s, z: p.z + f.z * d + rt.z * s });
    const yaw = Math.atan2(f.x, f.z); const ctr = ahead(6, 0); const el = 0.8;
    const zb = (o) => ({ owner: 'foe', type: 'grass', targets: ['ally'], ...o });
    window.__pattern = (name, lock) => {
      if (name === 'ripple') return [1.5, 2.4, 3.2].map((r, i) => zb({ id: 9000 + i, shape: 'circle', x: ctr.x, z: ctr.z, r, parryable: true, locked: lock, left: 0.5 + 0.3 * i, of: el + 0.5 + 0.3 * i }));
      if (name === 'cross') return [Math.PI / 4, -Math.PI / 4].map((t, i) => { const d = yaw + t; return zb({ id: 9100 + i, shape: 'strip', dir: d, length: 8, width: 1.4, x: ctr.x - Math.sin(d) * 4, z: ctr.z - Math.cos(d) * 4, parryable: false, locked: lock, left: 0.5 + 0.3 * i, of: el + 0.5 + 0.3 * i }); });
      const foe = ahead(10, 0);
      return [-2.4, 0, 2.4].map((s, i) => { const aim = ahead(3.5, s); return zb({ id: 9200 + i, shape: 'bolt', x: foe.x, z: foe.z, r: 0.5, dir: Math.atan2(aim.x - foe.x, aim.z - foe.z), aimAt: aim, parryable: false, locked: lock, left: 0.5 + 0.1 * i, of: el + 0.5 + 0.1 * i }); });
    };
    window.__showPattern = (name) => { const L = g.live; L.zoneFx.hide(); L.zoneFx.update(window.__pattern(name, false), window.__colour);
      const zs = window.__pattern(name, true); L.zoneFx.update(zs.map((z) => ({ ...z, left: z.left + 0.4 })), window.__colour); L.zoneFx.update(zs, window.__colour); };
  })()`);
  for (const name of ['ripple', 'cross', 'fan']) { await page.eval(`window.__showPattern('${name}')`); await sleep(700); await shot(`noon-pattern-${name}`); }
  // Dusk: the same board in low light (the lock flash and two steady states).
  await page.eval(`(() => { const g = window.wildbond; g.sky.hour = 18.4; g.sky.refreshEnvironment(); })()`);
  await sleep(1500);
  for (const st of [states[1], states[4], states[0], states[5]]) { await page.eval(`window.__show(${JSON.stringify({ ...st, id: st.id + 1000 })})`); await sleep(700); await shot(`dusk-${st.name}`); }
  await page.eval(`(() => { const g = window.wildbond; g.live.zoneFx.hide(); g.player.frozen = false; g.grass.setClearing(0, 0, 0); g.sky.hour = 11; g.sky.refreshEnvironment(); })()`);
  await sleep(1200);

  // --- 2. real fights ---------------------------------------------------------------------------------
  const fights = [];
  if (!process.env.SKIP_FIGHTS) {
    await page.eval(`(() => { const g = window.wildbond; const L = g.live;
      L.autoCommand = () => null;   // nobody attacks, so the fight lasts until the signature comes
      L.autoParry = (F) => { const z = F.threat(); return z && z.parryable && z.pressed === null && F.time >= z.impact - 0.05 ? F.time : null; };
      L.autoApprentice = null; })()`);
    for (const [species, temper] of FOES) {
      await page.eval(`(() => { const g = window.wildbond; const x = 150, z = 110; g.player.placeAt(new g.THREE.Vector3(x, g.field.heightAt(x, z), z), Math.PI); g.player.cam.initialised = false; })()`);
      await sleep(400);
      await page.eval(`window.wildbond.debugLive('${species}'${temper ? `, '${temper}'` : ''})`);
      await page.waitFor(`window.wildbond.modes.name === 'live'`, 20000);
      const seen = { species, temper: temper ?? null, pattern: null, zones: null, pulse: 0 };
      // Waits (up to 60 s) for the foe's signature PATTERN (a zone with pattern set), then shoots it while
      // it follows, just after its lock and close to impact, and measures the lock pulse (accent quads).
      const ok = await page.waitFor(`(() => { const F = window.wildbond.live.fight; return F.over || F.zones.some((z) => z.owner === 'foe' && z.pattern && !z.done && !z.locked && z.impact - F.time > 0.7); })()`, 60000).catch(() => false);
      if (ok && !(await page.eval('!!window.wildbond.live.fight.over'))) {
        await shot(`fight-${species}-a-track`);
        const lock = await page.eval(`(async () => { const g = window.wildbond; const F = g.live.fight; const wait = (ms) => new Promise((r) => setTimeout(r, ms));
          const t0 = performance.now(); while (!F.over && !F.zones.some((z) => z.owner === 'foe' && z.pattern && z.locked) && performance.now() - t0 < 8000) await wait(5);
          let pulse = 0; const t1 = performance.now(); while (performance.now() - t1 < 350) { for (const p of g.live.zoneFx.pool) if (p.accent.mesh.visible) pulse = Math.max(pulse, p.accent.n); await wait(10); }
          const v = F.zones.filter((z) => z.owner === 'foe' && !z.done);
          return { pulse, pattern: v.find((z) => z.pattern)?.pattern ?? null, zones: v.map((z) => z.shape + (z.parryable ? '+P' : '') + (z.locked ? '+L' : '') + ' ' + (z.impact - F.time).toFixed(2)) }; })()`, 20000);
        Object.assign(seen, lock);
        await shot(`fight-${species}-b-locked`);
        await page.waitFor(`(() => { const F = window.wildbond.live.fight; return F.over || F.zones.some((z) => z.owner === 'foe' && !z.done && z.locked && z.impact - F.time < 0.2); })()`, 8000).catch(() => {});
        await shot(`fight-${species}-c-late`);
      }
      await page.eval(`(() => { const F = window.wildbond.live.fight; if (!F.over) F.end('fled'); })()`);
      await page.waitFor(`window.wildbond.modes.name === 'explore'`, 15000).catch(() => {});
      await sleep(800);
      fights.push(seen);
    }
  }
  const after = await page.eval('window.__programs()');
  return { pass: before.vertex === after.vertex && before.fragment === after.fragment && fights.every((f) => !f.pattern || f.pulse > 0), programs: { before, after }, fights, shots };
}
