// Choosing which move to forget (NEXT-PLAN Stage 4 item 2). A Lv 10 Zephling knows four moves and
// learns Updraft at 11: win one fight, and the picker must open with the new move on top, the four
// known moves and "keep them" below. Clicks Gust; Updraft must take Gust's slot on the wheel.
// The wheel is answered by this check (not battle.autoChoose, which bypasses the picker).
//   node scripts/browser.mjs scripts/checks/forget-move.mjs
const OUT = process.env.WILDBOND_OUT || 'C:/Users/Arnav/AppData/Local/Temp/claude/audit';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLIP = { x: 0, y: 0, width: 1600, height: 755, scale: 0.5 };
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2); })()`);
  await page.waitFor('window.wildbond.party.length > 0', 60000);
  await page.eval(`(() => { const g = window.wildbond; g.debug.toggle(false); g.sky.hour = 11; g.weatherSystem.force('clear', true);
    const V = g.THREE.Vector3; g.player.placeAt(new V(150, g.field.heightAt(150, 110), 110), Math.PI);
    const z = g.party[0]; const lv = g.roster.create(z.speciesId, 10); z.level = 10; z.moves = lv.moves; z.xp = g.roster.xpForLevel(11) - 1;
    z.hp = g.roster.stats(z).hp; g.battle.autoGrade = 'perfect'; g.debugBattle('thistlewisp', 3); })()`, 60000);
  const before = await page.eval('window.wildbond.party[0].moves.slice()');
  // Answer the wheel with the basic Strike until the picker opens (or the battle ends).
  let opened = false;
  for (let i = 0; i < 200 && !opened; i += 1) {
    await sleep(150);
    opened = await page.eval(`(() => { const ui = window.wildbond.battle.ui; if (ui.chooseResolve && !ui.partyResolve) ui.commitBasic();
      return !!ui.partyResolve && document.querySelector('.bt-party .bt-newmove') !== null; })()`);
  }
  const out = { before, opened };
  if (opened) {
    await sleep(400);
    await page.shot(`${OUT}/forget-picker.png`, CLIP);
    out.picker = await page.eval(`(() => { const p = document.querySelector('.bt-party');
      return { heading: p.querySelector('h3').textContent, newMove: p.querySelector('.bt-newmove b').textContent,
        rows: [...p.querySelectorAll('.bt-member')].map((b) => b.querySelector('b').textContent),
        cursorOn: p.querySelector('.bt-member.sel b')?.textContent ?? null, message: document.querySelector('.bt-message')?.textContent,
        foePlate: document.querySelector('.bt-foe .bt-hpnum')?.textContent }; })()`);
    await page.eval(`[...document.querySelectorAll('.bt-party .bt-member')].find((b) => b.querySelector('b').textContent === 'Gust').click()`);
    await sleep(2500);
  }
  out.after = await page.eval('window.wildbond.party[0].moves.slice()');
  out.log = await page.eval(`(() => [...(window.wildbond.battle.log ?? [])].slice(-14))()`);
  return { out, errors: page.console.filter((l) => /error|invalid action/i.test(l)).slice(0, 5) };
}
