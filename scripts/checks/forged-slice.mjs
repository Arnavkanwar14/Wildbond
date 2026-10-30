// FORGE-PLAN stage 2: the forged Cinderlet as the companion (idle, walking, following) and in battle (attack and
// hit clips). Run once plain and once with ?models=legacy for the side-by-side.
//   node scripts/browser.mjs scripts/checks/forged-slice.mjs "http://localhost:5180/?notitle[&models=legacy]"
const OUT = process.env.REVIEW_OUT || 'C:/dev/Wildbond/review';
const TAG = process.env.TAG || 'forged';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLIP = { x: 0, y: 0, width: 1600, height: 755, scale: 0.5 };
const key = (code, down) => `window.dispatchEvent(new KeyboardEvent('${down ? 'keydown' : 'keyup'}', { code: '${code}' }))`;
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.eval(`(() => { const g = window.wildbond; const i = g.prologue.buttons.findIndex((b) => /cinderlet/i.test(b.textContent)); if (g.prologue.active) g.prologue.choose(Math.max(0, i)); g.sky.hour = 11; g.weatherSystem.force('clear', true); g.wild.enabled = false; for (const c of [...g.wild.creatures]) g.wild.remove(c); })()`);
  await sleep(3000);
  await page.shot(`${OUT}/${TAG}-idle.png`, CLIP);
  await page.eval(key('KeyW', true)); await sleep(1500);
  await page.shot(`${OUT}/${TAG}-walk.png`, CLIP);
  await page.eval(key('KeyW', false)); await sleep(1500);
  await page.shot(`${OUT}/${TAG}-follow.png`, CLIP);
  await page.eval(`(() => { const b = window.wildbond.battle; b.autoGrade = 'perfect'; b.autoChoose = (o) => ({ kind: 'move', moveId: o.moves[0].id }); return window.wildbond.debugBattle('bramblehog', 5); })()`);
  for (const t of [2500, 1300, 1400]) { await sleep(t); await page.shot(`${OUT}/${TAG}-battle-${t}.png`, CLIP); }
  return { companion: await page.eval(`window.wildbond.companion.built.id`), forged: await page.eval(`!!window.wildbond.companion.built.modelMesh`), errors: page.console.filter((l) => /error|no model/i.test(l)).slice(0, 5) };
}
