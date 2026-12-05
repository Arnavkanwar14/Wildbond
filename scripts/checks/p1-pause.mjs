// UPGRADE-PLAN P1: Esc pauses both fights. Live fight: the fight clock (F.time) stands still under the
// pause menu and runs again after. Turn battle: pauses at the move wheel (battle.clock stands still);
// Esc during a timing ring opens the menu only once the ring is over (the ring is wall-clock timed).
// In a fight the menu has no Journal, Save or Save-and-quit; closing it gives the mouse back as it was.
//   node scripts/browser.mjs scripts/checks/p1-pause.mjs
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.waitFor('window.wildbond.prologue.active', 60000).catch(() => {});
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(0); g.sky.hour = 11; g.weatherSystem.force('clear', true); })()`);
  await page.waitFor('window.wildbond.party.length > 0', 60000);
  await page.eval(`(() => { const g = window.wildbond; const x = 150, z = 110; g.player.placeAt(new g.THREE.Vector3(x, g.field.heightAt(x, z), z), Math.PI); g.player.cam.initialised = false; })()`);
  await sleep(2500);
  const esc = async () => { await page.eval(`window.wildbond.input.press('Escape')`); await sleep(120); await page.eval(`window.wildbond.input.release('Escape')`); await sleep(200); };
  const items = () => page.eval(`[...document.querySelectorAll('.sc-menu button')].map((b) => b.textContent)`);
  const mode = () => page.eval(`window.wildbond.screens.mode`);
  const out = {};

  // Live fight.
  await page.eval(`(() => { const g = window.wildbond; const L = g.live; L.autoCommand = null; L.autoParry = null; L.autoApprentice = null; return g.debugLive('bramblehog', 'docile'); })()`);
  await page.waitFor(`window.wildbond.modes.name === 'live'`, 20000);
  await sleep(1500);
  await esc();
  const t0 = await page.eval('window.wildbond.live.fight.time');
  out.live = { menu: await mode(), items: await items() };
  await sleep(2000);
  out.live.heldTime = (await page.eval('window.wildbond.live.fight.time')) === t0;
  await esc();
  out.live.closed = (await mode()) === null;
  await sleep(1000);
  out.live.runsAfter = (await page.eval('window.wildbond.live.fight.time')) > t0;
  await page.eval(`window.wildbond.modes.set('explore')`);
  await page.waitFor(`window.wildbond.modes.name === 'explore'`, 20000);
  await sleep(1500);

  // Turn battle: pause at the wheel.
  await page.eval(`window.wildbond.debugBattle('bramblehog', 4)`);
  await page.waitFor(`window.wildbond.modes.name === 'battle' && !!window.wildbond.battle.ui.chooseResolve`, 30000);
  await sleep(500);
  await esc();
  const c0 = await page.eval('window.wildbond.battle.clock');
  out.battle = { menu: await mode(), items: await items() };
  await sleep(2000);
  out.battle.heldClock = (await page.eval('window.wildbond.battle.clock')) === c0;
  await esc();
  out.battle.closed = (await mode()) === null;
  out.battle.lockAfter = await page.eval('window.wildbond.input.pointerLock');
  await sleep(500);
  out.battle.runsAfter = (await page.eval('window.wildbond.battle.clock')) > c0;

  // Esc during a ring waits for the ring.
  await page.eval(`window.wildbond.battle.ui.commitMove(0)`);
  await page.waitFor(`!!window.wildbond.battle.ring`, 15000);
  await esc();
  out.ring = { duringRing: await page.eval(`window.wildbond.battle.ring ? window.wildbond.screens.mode : 'ring over'`) };
  await page.waitFor(`!window.wildbond.battle.ring`, 15000);
  await sleep(300);
  out.ring.afterRing = await mode();
  await esc();

  // Finish the battle.
  await page.eval(`(() => { const b = window.wildbond.battle; b.autoGrade = 'perfect'; b.autoChoose = (o) => ({ kind: 'move', moveId: ([...o.moves, o.basic].find((m) => m && m.affordable)).id }); b.autoEvolve = 0; b.autoForget = -1; if (b.ui.chooseResolve) b.ui.commitMove(0); })()`);
  await page.waitFor(`window.wildbond.modes.name === 'explore'`, 120000).catch(() => {});
  out.endMode = await page.eval('window.wildbond.modes.name');

  const fightMenu = (i) => i.length === 3 && !i.some((t) => /Save|Journal/.test(t));
  const pass = out.live.menu === 'pause' && fightMenu(out.live.items) && out.live.heldTime && out.live.closed && out.live.runsAfter
    && out.battle.menu === 'pause' && fightMenu(out.battle.items) && out.battle.heldClock && out.battle.closed && out.battle.lockAfter === false && out.battle.runsAfter
    && out.ring.duringRing === null && out.ring.afterRing === 'pause' && out.endMode === 'explore';
  return { pass, ...out };
}
