// POLISH2 item 11: move body motion. (a) Every attacking move in moves.json names a style that
// exists. (b) Contact styles (lunge, slam) bring the attacker's front within reach + 0.2 m of the
// foe's at contact, for a small foe and a big one, from either side. (c) Projectile bolts land
// within 30 ms of contact. (d) A real battle move runs its style through the controller.
// (e) A 6-frame strip per style on Zephling (loop frozen, stepped by hand), and lunge/slam on a
// lowbody (Cinderlet). (f) No new shader programs.
//   node scripts/browser.mjs scripts/checks/p2-moveanim.mjs
const OUT = process.env.WILDBOND_OUT || 'C:/Users/Arnav/AppData/Local/Temp/claude/audit';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLIP = { x: 0, y: 0, width: 1600, height: 755, scale: 0.4 };
const STYLES = ['lunge', 'slam', 'spin', 'breath', 'rear-cast', 'projectile'];
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2); g.debug?.toggle?.(false);
    g.sky.hour = 11; g.weatherSystem.force('clear', true); g.sky.refreshEnvironment(); })()`);
  await page.waitFor('window.wildbond.party.length > 0', 60000);
  await sleep(1500);
  const resolve = await page.eval(`(async () => { const moves = (await import('/data/moves.json')).default; const A = (await import('/data/moveanim.json')).default;
    const atk = Object.entries(moves).filter(([k, m]) => k[0] !== '_' && m.power > 0);
    return { attacking: atk.length, unresolved: atk.filter(([, m]) => !A.styles[m.anim ?? A.defaultStyle]).map(([k]) => k) }; })()`);
  const programs0 = await page.eval('window.wildbond.gfx.renderer._pipelines.programs.vertex.size + "/" + window.wildbond.gfx.renderer._pipelines.programs.fragment.size');
  // (d) a real move through the menu: the first attacking move.
  await page.eval(`(() => { const g = window.wildbond; g.battle.autoGrade = 'resonant'; g.battle.lastPerformSeen = null;
    g.battle.autoChoose = (o) => { const m = o.moves.find((x) => x.power > 0 && x.affordable) ?? o.basic; return { kind: 'move', moveId: m.id }; };
    g.debugBattle('thistlewisp', 3); })()`);
  await page.waitFor(`window.wildbond.battle.arena.lastPerform`, 30000).catch(() => {});
  const real = await page.eval('window.wildbond.battle.arena.lastPerform ?? null');
  await page.waitFor(`window.wildbond.modes.name === 'explore'`, 60000).catch(() => {});
  await sleep(800);
  // (b)(c) measured by stepping the arena by hand with the loop frozen.
  const measure = async (foe, sides) => {
    await page.eval(`(() => { const g = window.wildbond; g.battle.autoChoose = null; g.battle.arena.lastPerform = null; g.debugBattle('${foe}', 5); })()`);
    await page.waitFor('window.wildbond.battle.ui.chooseResolve', 30000);
    await sleep(600);
    const r = await page.eval(`(() => { const g = window.wildbond, A = g.battle.arena; g.loop.stop(); const out = {};
      for (const side of ${JSON.stringify(sides)}) for (const st of ['lunge', 'slam', 'projectile']) {
        A.perform(side, st, 0.65, 'wind');
        for (let i = 0; i < 200 && A.sides[side].perf; i += 1) A.update(1 / 60);
        out[side + ':' + st] = A.lastPerform;
      }
      g.loop.start(); return out; })()`);
    await page.eval(`(() => { const g = window.wildbond; g.battle.autoChoose = () => ({ kind: 'flee' }); })()`);
    await page.eval(`window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyX' }))`);
    await page.waitFor(`window.wildbond.modes.name === 'explore'`, 30000).catch(() => {});
    await page.eval(`window.wildbond.battle.autoChoose = null`);
    await sleep(800);
    return r;
  };
  const small = await measure('thistlewisp', ['ally', 'foe']);
  const big = await measure('boulderhide', ['ally', 'foe']);
  // (e) strips: Zephling every style, then Cinderlet lunge + slam.
  const shots = [];
  const strip = async (tag, styles) => {
    await page.eval(`(() => { const g = window.wildbond; g.battle.autoChoose = null; g.debugBattle('thistlewisp', 5); })()`);
    await page.waitFor('window.wildbond.battle.ui.chooseResolve', 30000);
    await sleep(800);
    for (const st of styles) {
      await page.eval(`(() => { const g = window.wildbond, A = g.battle.arena; g.loop.stop(); A.perform('ally', '${st}', 0.8, 'fire'); })()`);
      const frames = [-600, -350, -150, 0, 150, 450];
      let t = await page.eval(`window.wildbond.battle.arena.sides.ally.perf.t`);
      for (let f = 0; f < frames.length; f += 1) {
        const steps = Math.max(0, Math.round((frames[f] - t) / (1000 / 60)));
        await page.eval(`(() => { const g = window.wildbond; for (let i = 0; i < ${steps}; i += 1) { g.battle.arena.update(1 / 60); g.battle.vfx.update(1 / 60, 1 / 60); } g.loop.advance(0, { render: true }); })()`);
        t += steps * (1000 / 60);
        await sleep(450);
        const file = `${OUT}/p2-move-${tag}-${st}-${f}.png`;
        await page.shot(file, CLIP);
        shots.push(file);
      }
      await page.eval(`(() => { const g = window.wildbond, A = g.battle.arena; for (let i = 0; i < 200 && A.sides.ally.perf; i += 1) A.update(1 / 60); g.loop.start(); })()`);
    }
    await page.eval(`(() => { const g = window.wildbond; g.battle.autoChoose = () => ({ kind: 'flee' }); })()`);
    await page.eval(`window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyX' }))`);
    await page.waitFor(`window.wildbond.modes.name === 'explore'`, 30000).catch(() => {});
    await page.eval(`window.wildbond.battle.autoChoose = null`);
    await sleep(800);
  };
  await strip('zephling', STYLES);
  const lowbody = await page.eval(`(() => { const g = window.wildbond; g.party.unshift(g.roster.create('cinderlet', 5)); return g.party[0].speciesId; })()`);
  if (lowbody === 'cinderlet') await strip('cinderlet', ['lunge', 'slam']);
  const programs1 = await page.eval('window.wildbond.gfx.renderer._pipelines.programs.vertex.size + "/" + window.wildbond.gfx.renderer._pipelines.programs.fragment.size');
  const A = (await page.eval(`(async () => (await import('/data/moveanim.json')).default.reach)()`));
  const contactOk = [small, big].every((m) => ['ally', 'foe'].every((s) => ['lunge', 'slam'].every((st) => m[s + ':' + st] && m[s + ':' + st].gap <= A + 0.2)));
  const boltOk = [small, big].every((m) => ['ally', 'foe'].every((s) => m[s + ':projectile'] && Math.abs(m[s + ':projectile'].landErr) <= 30));
  const pass = resolve.unresolved.length === 0 && contactOk && boltOk && !!real?.name && programs0 === programs1;
  return { pass, resolve, real, small, big, contactOk, boltOk, lowbody, programs: [programs0, programs1], shots: shots.length, errors: page.console.filter((l) => /error/i.test(l)).slice(0, 5) };
}
