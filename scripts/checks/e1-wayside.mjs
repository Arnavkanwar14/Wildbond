// E1 wayside: signposts at road junctions and stepping stones at the river crossing.
//   node scripts/browser.mjs scripts/checks/e1-wayside.mjs
const OUT = process.env.WILDBOND_OUT || 'C:/Users/bifro/AppData/Local/Temp/claude/C--Users-bifro-OneDrive-Desktop-LegionFanController/2151f562-bcdb-401c-b304-1393aee159eb/scratchpad';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLIP = { x: 0, y: 0, width: 1600, height: 755, scale: 0.5 };
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  const info = await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2); g.flying = true; g.debug.toggle(false); g.sky.hour = 11; g.sky.refreshEnvironment();
    const V = g.THREE.Vector3;
    window.__at = (fx, fy, fz, tx, ty, tz) => { g.fly.lookFrom(new V(fx, g.field.heightAt(fx, fz) + fy, fz), new V(tx, g.field.heightAt(tx, tz) + ty, tz)); g.gfx.grade.snap(g.field.zoneAt(fx, fz)?.id ?? null); };
    return { signposts: g.wayside.signposts, stones: g.wayside.stones, ms: g.timings.wayside }; })()`, 60000);
  const views = {
    fork: 'window.__at(120, 4, 72, 114, 1.5, 64)',
    crossing: 'window.__at(-36, 3, 62, -43, 0.4, 56)',
    square: 'window.__at(26, 4, 160, 18, 1, 150)',
  };
  for (const [k, code] of Object.entries(views)) {
    await page.eval(code, 60000); await sleep(2500);
    await page.shot(`${OUT}/e1-${k}.png`, CLIP);
  }
  return { info, errors: page.console.filter((l) => /error/i.test(l)).slice(0, 5) };
}
