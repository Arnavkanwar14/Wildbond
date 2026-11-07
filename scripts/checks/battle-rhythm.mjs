// Battle rhythm (docs/BATTLE-PLAN.md, 2026-11-07): Focus pips, the Break bar, the intent's ring speed,
// costs on the wheel, then a few auto-played turns with every brace a parry. Checks the new events
// reach the 3D battle without errors and shoots the menu and a parry.
//   node scripts/browser.mjs scripts/checks/battle-rhythm.mjs "http://localhost:5180/?notitle&quality=medium"
const OUT = process.env.WILDBOND_OUT || 'C:/Users/Arnav/AppData/Local/Temp/claude/audit';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLIP = { x: 0, y: 0, width: 1600, height: 755, scale: 0.6 };
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.eval(`(async () => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(1); })()`);
  await page.waitFor('window.wildbond.party.length > 0', 60000);
  await sleep(1500);
  await page.eval(`(async () => { const g = window.wildbond; g.debug.toggle(false); g.sky.hour = 11;
    const V = g.THREE.Vector3; g.player.placeAt(new V(150, g.field.heightAt(150, 110), 110), Math.PI);
    g.party[0].level = 13; g.party[0].moves = ['rock-butt', 'quake-stomp', 'stone-skin', 'mud-kick']; g.party[0].hp = g.roster.stats(g.party[0]).hp;
    g.battle.autoGrade = null; g.battle.autoChoose = null; g.debugBattle('pebblehorn', 13); })()`, 60000);
  await page.waitFor(`window.wildbond.battle.ui.chooseResolve !== null && window.wildbond.battle.ui.chooseResolve !== undefined`, 60000);
  await sleep(600);
  const menu = await page.eval(`(() => { const el = document.querySelector('.battle');
    return { pips: el.querySelectorAll('.bt-ally .bt-focus i.on').length, pipsMax: el.querySelectorAll('.bt-ally .bt-focus i').length,
      breakBar: !!el.querySelector('.bt-foe .bt-break'), intent: el.querySelector('.bt-intent').textContent,
      labels: [...el.querySelectorAll('.bt-label')].map((l) => l.textContent + (l.classList.contains('dim') ? ' [dim]' : '')),
      basic: el.querySelector('.bt-basic').textContent }; })()`);
  await page.shot(`${OUT}/rhythm-menu.png`, CLIP);

  // Auto-play: Mud Kick / Strike, every ring Perfect (strikes Perfect, braces parry).
  await page.eval(`(() => { const g = window.wildbond; const b = g.battle; b.autoGrade = 'perfect';
    window.__events = []; const play = b.present.bind(b); b.present = (ev) => { window.__events.push(ev.type); return play(ev); };
    let n = 0; b.autoChoose = (o) => ({ kind: 'move', moveId: (n++ % 2 ? o.basic.id : 'mud-kick') });
    b.ui.commit({ kind: 'move', moveId: 'mud-kick' }); })()`);
  let shot = false;
  for (let i = 0; i < 80; i += 1) {
    await sleep(150);
    const s = await page.eval(`(() => ({ ev: window.__events.slice(-1)[0], over: window.wildbond.modes.name !== 'battle' || window.wildbond.battle.battle.over }))()`);
    if (!shot && s.ev === 'counter') { await sleep(250); await page.shot(`${OUT}/rhythm-counter.png`, CLIP); shot = true; }
    if (s.over) break;
  }
  const events = await page.eval('window.__events');
  const seen = Object.fromEntries(['timing', 'hit', 'focus', 'break-fill', 'break', 'broken-skip', 'counter'].map((k) => [k, events.filter((e) => e === k).length]));
  return { menu, seen, shot, errors: page.console.filter((l) => /error|invalid action/i.test(l)).slice(0, 5) };
}
