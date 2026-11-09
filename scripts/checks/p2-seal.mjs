// POLISH2 item 8: the Seal Card count-in. Throws a card from the real menu (Q) without pressing,
// and records when the ring shows and when each count-in sound plays: three beats on the ring's
// clock at impact -400, -200 and 0 ms. The first throws show the large hint. Grading itself is
// untouched (p2-battle-help.mjs checks Off grades exactly as before).
//   node scripts/browser.mjs scripts/checks/p2-seal.mjs
const OUT = process.env.WILDBOND_OUT || 'C:/Users/Arnav/AppData/Local/Temp/claude/audit';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLIP = { x: 0, y: 0, width: 1600, height: 755, scale: 0.5 };
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(0); g.debug?.toggle?.(false);
    g.sky.hour = 11; g.weatherSystem.force('clear', true); g.sky.refreshEnvironment(); })()`);
  await page.waitFor('window.wildbond.party.length > 0', 60000);
  await sleep(1500);
  await page.eval(`(() => { const g = window.wildbond; g.flags.sealThrows = 0; g.inventory.sealCards = 5; g.battle.autoChoose = null; g.battle.autoGrade = null;
    g.screens.settings.timingAssist = 'off'; g.screens.apply();
    window.__log = []; const play = g.sfx.play.bind(g.sfx); g.sfx.play = (n, o) => { window.__log.push([n, performance.now()]); return play(n, o); };
    g.debugBattle('thistlewisp', 3); })()`);
  await page.waitFor('window.wildbond.battle.ui.chooseResolve', 30000);
  await page.eval(`(() => { const ring = document.querySelector('.bt-ring'); window.__shown = null;
    new MutationObserver(() => { if (!ring.hidden && window.__shown === null) window.__shown = performance.now(); }).observe(ring, { attributes: true, attributeFilter: ['hidden'] });
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyQ' })); setTimeout(() => window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyQ' })), 50); })()`);
  await page.waitFor('window.__shown !== null', 15000);
  await sleep(1800);
  const res = await page.eval(`(() => { const s = window.__shown; const beats = window.__log.filter(([n]) => n === 'countTick' || n === 'countGo').map(([n, t]) => [n, Math.round(t - s)]);
    return { beats, hint: document.querySelector('.bt-ring-hint').textContent, big: document.querySelector('.bt-ring').classList.contains('big-hint'), throws: window.wildbond.flags.sealThrows }; })()`);
  // A second throw, frozen mid-ring (the loop stopped, so the ring cannot resolve) for a picture.
  await page.waitFor(`window.wildbond.battle.ui.chooseResolve || window.wildbond.modes.name !== 'battle'`, 30000);
  await page.eval(`(() => { window.__shown = null; window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyQ' })); setTimeout(() => window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyQ' })), 50); })()`);
  await page.waitFor('window.__shown !== null', 15000).catch(() => {});
  await page.eval('window.wildbond.loop.stop()');
  await sleep(300);
  await page.shot(`${OUT}/p2-seal-countin.png`, CLIP);
  await page.eval('window.wildbond.loop.start()');
  const want = [200, 400, 600];
  const pass = res.beats.length === 3 && res.beats.every(([, t], i) => Math.abs(t - want[i]) <= 40) && res.beats[2][0] === 'countGo' && /third beat/.test(res.hint) && res.throws === 1;
  return { pass, want, ...res, shot: `${OUT}/p2-seal-countin.png`, errors: page.console.filter((l) => /error/i.test(l)).slice(0, 5) };
}
