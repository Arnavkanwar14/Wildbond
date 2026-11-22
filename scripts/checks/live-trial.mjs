// The real-time command fight TRIAL (src/battle/live.js + liveMode.js), headless: starts one fight
// with a Bramblehog in Sunmeadow from ?live, plays it with a scripted player (commands any ready
// move, parries every ring), and checks it ends in a win, returns to explore, compiles no new
// shader programs, and that a second fight left alone ends in a loss. Screenshots of the start, a
// closing ring and the end. Judging the FEEL is Arnav's: this only proves it runs.
// Then a pass with REAL key events (B spawns, 1 commands, Space parries without a jump) and a look at
// the companion after the loss (no held faint, it walks with him). EGG=0|1|2 picks the starter.
//   EGG=1 node scripts/browser.mjs scripts/checks/live-trial.mjs "http://localhost:5180/?notitle&live"
const OUT = process.env.WILDBOND_OUT || 'C:/Users/Arnav/AppData/Local/Temp/claude/audit';
const FOE = `'${process.env.FOE || 'bramblehog'}', '${process.env.TEMPERAMENT || 'territorial'}'`; // FOE / TEMPERAMENT pick the foe brain
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLIP = { x: 0, y: 0, width: 1600, height: 755, scale: 0.75 };
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.waitFor('window.wildbond.prologue.active', 60000).catch(() => {});
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(${+(process.env.EGG ?? 0)}); g.debug?.toggle?.(false); })()`);
  await page.waitFor('window.wildbond.party.length > 0', 60000);
  await page.eval(`(() => { const g = window.wildbond; g.sky.hour = 11; g.weatherSystem.force('clear', true); g.sky.refreshEnvironment();
    const x = 150, z = 110; g.player.placeAt(new g.THREE.Vector3(x, g.field.heightAt(x, z), z), Math.PI); g.player.cam.initialised = false;
    window.__programs = () => { const p = g.gfx.renderer._pipelines.programs; return { vertex: p.vertex.size, fragment: p.fragment.size }; }; })()`);
  await sleep(3000);
  const before = await page.eval('window.__programs()');
  const shots = [];
  const shot = async (n) => { const f = `${OUT}/live-${n}.png`; await page.shot(f, CLIP); shots.push(f); };

  // Fight 1: a scripted player that commands and parries.
  await page.eval(`(() => { const g = window.wildbond; const L = g.live;
    L.autoCommand = (F) => { if (F.ally.act) return null; const i = F.view().moves.findIndex((m) => m.cool <= 0); return i >= 0 ? i : null; };
    L.autoParry = (F) => { const z = F.threat(); return z && z.parryable && z.pressed === null && F.time >= z.impact - 0.05 ? F.time : null; };
    // A zone it cannot parry (a charge lane, a bolt): the apprentice steps aside once it locks, so the creature leaps out.
    let side = null; L.autoApprentice = (F) => { const z = F.threat(); const p = g.player.position; if (!z || z.parryable || !z.locked) { side = null; return null; }
      if (!side) side = { x: F.app.at.x, z: F.app.at.z, t: F.time }; const k = Math.min(1, (F.time - side.t) * 3.6); return { x: side.x + Math.cos(z.dir ?? 0) * k, z: side.z - Math.sin(z.dir ?? 0) * k }; };
    return g.debugLive(${FOE}); })()`);
  await page.waitFor(`window.wildbond.modes.name === 'live'`, 20000);
  await sleep(1200); await shot('1-start');
  await page.waitFor(`window.wildbond.live.fight.view().ring && window.wildbond.live.fight.view().ring.left < 0.5`, 30000).catch(() => {});
  await shot('2-ring');
  await page.waitFor(`window.wildbond.live.fight.over`, 120000);
  await sleep(600); await shot('3-end');
  const first = await page.eval(`(() => { const L = window.wildbond.live; const F = L.fight; const n = (t) => L.log.filter((x) => x === t).length;
    return { result: F.over, seconds: +F.time.toFixed(1), commands: n('command'), rings: n('windup'), hits: n('hit'), parries: n('parry-press'), counters: n('counter'), dodged: n('dodged') }; })()`);
  await page.waitFor(`window.wildbond.modes.name === 'explore'`, 15000);
  const back = await page.eval(`window.wildbond.modes.name`);

  // Fight 2: nobody answers - the creature should lose.
  await page.eval(`(() => { const g = window.wildbond; g.live.autoCommand = () => null; g.live.autoParry = () => null; g.live.autoApprentice = null; return g.debugLive(${FOE}); })()`);
  await page.waitFor(`window.wildbond.modes.name === 'live'`, 20000);
  await page.waitFor(`window.wildbond.live.fight.over`, 120000);
  const second = await page.eval(`({ result: window.wildbond.live.fight.over, seconds: +window.wildbond.live.fight.time.toFixed(1) })`);
  await page.waitFor(`window.wildbond.modes.name === 'explore'`, 15000);
  // After the loss: the companion is not left fainted, and it follows when he walks.
  await sleep(800);
  const tap = (code, hold = 60) => page.eval(`(() => { window.dispatchEvent(new KeyboardEvent('keydown', { code: '${code}' })); setTimeout(() => window.dispatchEvent(new KeyboardEvent('keyup', { code: '${code}' })), ${hold}); })()`);
  const c0 = await page.eval(`(() => { const c = window.wildbond.companion; return { x: c.position.x, z: c.position.z, oneShot: !!c.anim.oneShot, state: c.anim.state }; })()`);
  await tap('KeyW', 1500); await sleep(2200);
  const c1 = await page.eval(`(() => { const c = window.wildbond.companion; return { x: c.position.x, z: c.position.z, state: c.anim.state }; })()`);
  await shot('4-after-loss');
  const companion = { afterLoss: c0, moved: +Math.hypot(c1.x - c0.x, c1.z - c0.z).toFixed(2) };

  // Real keys: B spawns, 1 commands, Space as a ring closes parries and does not jump.
  await page.eval(`(() => { const g = window.wildbond; g.live.autoCommand = null; g.live.autoParry = null; g.live.autoApprentice = null; })()`);
  await tap('KeyB'); await page.waitFor(`window.wildbond.modes.name === 'live'`, 10000);
  await sleep(300); await tap('Digit1');
  await page.waitFor(`window.wildbond.live.fight.threat() || window.wildbond.live.fight.over`, 20000);
  const keys = await page.eval(`(async () => { const g = window.wildbond; const F = g.live.fight; const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    while (F.threat() && F.threat().impact - F.time > 0.06) await wait(5);
    const y0 = g.player.position.y; window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' })); setTimeout(() => window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space' })), 60);
    let rise = 0; for (let i = 0; i < 30; i += 1) { await wait(20); rise = Math.max(rise, g.player.position.y - y0); }
    await wait(400); return { log: [...new Set(g.live.log)], parryPressed: g.live.log.includes('parry-press'), commanded: g.live.log.includes('command'), rise: +rise.toFixed(2) }; })()`, 30000);
  // Apprentice actions with real keys: a Shift TAP rolls (and moves him), Q throws a Seal Card, R recalls;
  // the framing camera turns on its own while the mouse is still.
  const acts = await page.eval(`(async () => { const g = window.wildbond; const F = g.live.fight; const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const key = async (code, hold = 60) => { window.dispatchEvent(new KeyboardEvent('keydown', { code })); await wait(hold); window.dispatchEvent(new KeyboardEvent('keyup', { code })); };
    if (F.over) return { skipped: true };
    const yaw0 = g.player.cam.yaw; const p0 = { x: g.player.position.x, z: g.player.position.z };
    await key('ShiftLeft', 70); await wait(600);
    const moved = Math.hypot(g.player.position.x - p0.x, g.player.position.z - p0.z);
    await key('KeyQ'); await wait(300); await key('KeyR'); await wait(1500);
    const log = g.live.log;
    return { roll: log.includes('roll'), moved: +moved.toFixed(2), seal: log.includes('seal') || F.over === 'sealed', recall: log.includes('recall') || log.includes('refused'),
      camTurned: +Math.abs(g.player.cam.yaw - yaw0).toFixed(3), hud: document.querySelectorAll('.lv-acts span').length }; })()`, 30000);
  await page.eval(`window.wildbond.modes.set('explore')`); await sleep(500);
  // A fight finished with a Seal Card: the scripted player throws once the foe is low.
  await page.eval(`(() => { const g = window.wildbond; const L = g.live;
    L.autoCommand = (F) => { if (F.ally.act) return null; const i = F.view().moves.findIndex((m) => m.cool <= 0); return i >= 0 ? i : null; };
    L.autoParry = (F) => { const z = F.threat(); return z && z.parryable && z.pressed === null && F.time >= z.impact - 0.05 ? F.time : null; };
    L.autoSeal = (F) => { const c = F.view().controls; return F.foe.hp / F.foe.maxHp < 0.3 && c.seal.cool <= 0 && !c.down ? F.time : null; };
    return g.debugLive(${FOE}); })()`);
  await page.waitFor(`window.wildbond.modes.name === 'live'`, 20000);
  await page.waitFor(`window.wildbond.live.fight.over`, 120000);
  const sealFight = await page.eval(`(() => { const L = window.wildbond.live; return { result: L.fight.over, throws: L.log.filter((x) => x === 'seal').length }; })()`);
  await page.waitFor(`window.wildbond.modes.name === 'explore'`, 15000);
  await page.eval(`(() => { const L = window.wildbond.live; L.autoCommand = L.autoParry = L.autoSeal = null; })()`);
  const after = await page.eval('window.__programs()');
  const partHp = await page.eval(`window.wildbond.party.map((m) => [m.speciesId, m.level, m.hp])`);

  const pass = {
    won: first.result === 'win',
    backToExplore: back === 'explore',
    leftAloneLoses: second.result === 'lose',
    programs: before.vertex === after.vertex && before.fragment === after.fragment,
    companionNotFainted: !companion.afterLoss.oneShot && companion.afterLoss.state !== 'faint' && companion.moved > 1,
    realKeys: keys.commanded && keys.parryPressed && keys.rise < 0.15,
    actions: !!acts.skipped || (acts.roll && acts.moved > 1 && acts.seal && acts.recall && acts.hud === 4),
    sealFightEnds: ['sealed', 'win', 'lose', 'escaped'].includes(sealFight.result) && sealFight.throws > 0,
  };
  return { pass: Object.values(pass).every(Boolean), checks: pass, first, second, companion, keys, acts, sealFight, programs: { before, after }, party: partHp, shots,
    errors: page.console.filter((l) => /error/i.test(l)).slice(0, 8) };
}
