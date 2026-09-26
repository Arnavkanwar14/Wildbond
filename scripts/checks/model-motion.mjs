// An authored creature body in motion: Zephling as the companion following a walk, then in a
// battle (attack and hit clips). Screenshots only; the skin must follow the bones.
const OUT = process.env.REVIEW_OUT || 'C:/dev/Wildbond/review';
const FOE = process.env.FOE || 'bramblehog';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLIP = { x: 0, y: 0, width: 1600, height: 755, scale: 0.5 };
const key = (code, down) => `window.dispatchEvent(new KeyboardEvent('${down ? 'keydown' : 'keyup'}', { code: '${code}' }))`;
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2); g.sky.hour = 11; g.weatherSystem.force('clear', true); g.wild.enabled = false; for (const c of [...g.wild.creatures]) g.wild.remove(c); })()`);
  await sleep(2500);
  await page.eval(key('KeyW', true)); await sleep(1500);
  await page.shot(`${OUT}/model-walk.png`, CLIP);
  await page.eval(key('KeyW', false)); await sleep(1500);
  await page.shot(`${OUT}/model-follow.png`, CLIP);
  await page.eval(`(() => { const b = window.wildbond.battle; b.autoGrade = 'perfect'; b.autoChoose = (o) => ({ kind: 'move', moveId: o.moves[0].id }); return window.wildbond.debugBattle('${FOE}', 5); })()`);
  await sleep(5200);
  await page.shot(`${OUT}/model-battle-${FOE}.png`, CLIP);
  return { hasModel: await page.eval(`!!window.wildbond.companion.built.modelMesh`), errors: page.console.filter((l) => /error/i.test(l)).slice(0, 5) };
}
