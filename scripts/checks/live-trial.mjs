// The real-time command fight TRIAL (src/battle/live.js + liveMode.js), headless: starts one fight
// with a Bramblehog in Sunmeadow from ?live, plays it with a scripted player (commands any ready
// move, parries every ring), and checks it ends in a win, returns to explore, compiles no new
// shader programs, and that a second fight left alone ends in a loss. Screenshots of the start, a
// closing ring and the end. Judging the FEEL is Arnav's: this only proves it runs.
//   node scripts/browser.mjs scripts/checks/live-trial.mjs http://localhost:5180/?notitle&live
const OUT = process.env.WILDBOND_OUT || 'C:/Users/Arnav/AppData/Local/Temp/claude/audit';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLIP = { x: 0, y: 0, width: 1600, height: 755, scale: 0.75 };
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.waitFor('window.wildbond.prologue.active', 60000).catch(() => {});
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(0); g.debug?.toggle?.(false); })()`);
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
    L.autoParry = (F) => { const ai = F.foe.ai; return ai.state === 'windup' && ai.pressed === null && F.time >= ai.impact - 0.05 ? F.time : null; };
    return g.debugLive(); })()`);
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
  await page.eval(`(() => { const g = window.wildbond; g.live.autoCommand = () => null; g.live.autoParry = () => null; return g.debugLive(); })()`);
  await page.waitFor(`window.wildbond.modes.name === 'live'`, 20000);
  await page.waitFor(`window.wildbond.live.fight.over`, 120000);
  const second = await page.eval(`({ result: window.wildbond.live.fight.over, seconds: +window.wildbond.live.fight.time.toFixed(1) })`);
  await page.waitFor(`window.wildbond.modes.name === 'explore'`, 15000);
  const after = await page.eval('window.__programs()');
  const partHp = await page.eval(`window.wildbond.party.map((m) => [m.speciesId, m.level, m.hp])`);

  const pass = {
    won: first.result === 'win',
    backToExplore: back === 'explore',
    leftAloneLoses: second.result === 'lose',
    programs: before.vertex === after.vertex && before.fragment === after.fragment,
  };
  return { pass: Object.values(pass).every(Boolean), checks: pass, first, second, programs: { before, after }, party: partHp, shots,
    errors: page.console.filter((l) => /error/i.test(l)).slice(0, 8) };
}
