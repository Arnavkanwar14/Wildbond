// Grass as the player sees it: follow camera (not the fly camera) in Sunmeadow, at the Emberwick
// edge, and after walking forward (trample trail behind). Screenshots only.
const OUT = process.env.WILDBOND_OUT || 'C:/Users/bifro/AppData/Local/Temp/claude/C--Users-bifro-OneDrive-Desktop-LegionFanController/1a539463-1f73-42e8-90d2-e767f8806d81/scratchpad';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLIP = { x: 0, y: 0, width: 1600, height: 755, scale: 0.5 };
const key = (type, code) => `window.dispatchEvent(new KeyboardEvent('${type}', { code: '${code}' }))`;
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2); g.debug.toggle(false); g.sky.hour = 11; g.sky.refreshEnvironment();
    window.__place = (x, z, facing) => { const V = g.THREE.Vector3; g.player.placeAt(new V(x, g.field.heightAt(x, z), z), facing); g.gfx.grade.snap(g.field.zoneAt(x, z)?.id ?? null); }; })()`, 60000);
  await sleep(1500);
  const spots = { meadow: [150, 110, Math.PI], village: [40, 150, -Math.PI / 2] };
  for (const [k, [x, z, f]] of Object.entries(spots)) {
    await page.eval(`window.__place(${x}, ${z}, ${f})`); await sleep(3000);
    await page.shot(`${OUT}/grass-${k}.png`, CLIP);
  }
  await page.eval(`window.__place(150, 110, Math.PI)`); await sleep(2000);
  await page.eval(key('keydown', 'KeyW')); await sleep(2500); await page.eval(key('keyup', 'KeyW'));
  await page.eval(key('keydown', 'KeyS')); await sleep(300); await page.eval(key('keyup', 'KeyS'));
  await sleep(600);
  await page.shot(`${OUT}/grass-walked.png`, CLIP);
  return { pos: await page.eval('[window.wildbond.player.position.x, window.wildbond.player.position.z].map((v) => +v.toFixed(1))') };
}
