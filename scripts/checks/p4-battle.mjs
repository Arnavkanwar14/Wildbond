// P4 battle staging: battles at the village (houses around), in the meadow and in the forest,
// each against a small and a large foe. Screenshots plus the foe's on-screen height share.
const OUT = process.env.WILDBOND_OUT || 'C:/Users/Arnav/AppData/Local/Temp/claude/audit';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLIP = { x: 0, y: 0, width: 1600, height: 755, scale: 0.5 };
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2); g.debug.toggle(false); g.sky.hour = 11; g.sky.refreshEnvironment();
    g.battle.autoGrade = null; g.battle.autoChoose = null;
    window.__fight = (x, z, f, sp) => { const V = g.THREE.Vector3; g.player.placeAt(new V(x, g.field.heightAt(x, z), z), f); return g.debugBattle(sp, 4); };
    window.__share = () => { const a = g.battle.arena; const top = a.screen(a.point('foe', 1)); const bot = a.screen(a.point('foe', 0)); const at = a.screen(a.point('ally', 1)); const ab = a.screen(a.point('ally', 0));
      return { foe: +((bot.y - top.y) / innerHeight).toFixed(2), ally: +((ab.y - at.y) / innerHeight).toFixed(2), foeX: +(top.x / innerWidth).toFixed(2), allyX: +(at.x / innerWidth).toFixed(2) }; };
    window.__end = () => { g.modes.set('explore'); }; })()`, 60000);
  const out = {};
  for (const [k, x, z, f, sp] of [['village', 30, 165, 0, 'emberfly'], ['meadow', 150, 110, Math.PI, 'mosstusk'], ['forest', -130, 80, -1.9, 'hollowmoth']]) {
    await page.eval(`window.__fight(${x}, ${z}, ${f}, '${sp}')`); await sleep(4500);
    out[k] = await page.eval('window.__share()');
    await page.shot(`${OUT}/p4-${k}.png`, CLIP);
    await page.eval('window.__end()'); await sleep(1500);
  }
  out.errors = page.console.filter((l) => /error/i.test(l)).slice(0, 5);
  return out;
}
