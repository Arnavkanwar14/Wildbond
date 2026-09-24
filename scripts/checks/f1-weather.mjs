// F1 weather: rain forced in Sunmeadow and the village (screenshots), mist in Mossglen; a battle
// won in the rain counts winsRain; the machine produces rain within 20 simulated minutes.
const OUT = process.env.WILDBOND_OUT || 'C:/Users/bifro/AppData/Local/Temp/claude/audit';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLIP = { x: 0, y: 0, width: 1600, height: 755, scale: 0.5 };
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2); g.debug.toggle(false); g.sky.hour = 11;
    window.__place = (x, z, f) => { const V = g.THREE.Vector3; g.player.placeAt(new V(x, g.field.heightAt(x, z), z), f); g.gfx.grade.snap(g.field.zoneAt(x, z)?.id ?? null); }; })()`);
  await sleep(1500);
  const out = {};
  await page.eval(`window.wildbond.weatherSystem.force('rain', true); window.wildbond.weatherSystem.update(40, 'sunmeadow'); window.__place(150, 110, Math.PI)`);
  await sleep(3000); await page.shot(`${OUT}/f1-rain-meadow.png`, CLIP);
  await page.eval(`window.__place(30, 165, Math.PI * 0.8)`); await sleep(3000); await page.shot(`${OUT}/f1-rain-village.png`, CLIP);
  await page.eval(`window.wildbond.weatherSystem.force('mist', true); window.__place(-130, 80, -1.9)`); await sleep(3000); await page.shot(`${OUT}/f1-mist.png`, CLIP);
  // A battle in the rain.
  out.battle = await page.eval(`(async () => { const g = window.wildbond; g.weatherSystem.force('rain', true); const before = g.party[0].tallies.winsRain;
    g.battle.autoGrade = 'perfect'; g.battle.autoChoose = (o) => ({ kind: 'move', moveId: o.moves[0].id }); await g.debugBattle('thistlewisp', 2); const started = g.modes.name;
    const t0 = performance.now(); while (g.modes.name !== 'explore' && performance.now() - t0 < 110000) await new Promise((r) => setTimeout(r, 250));
    return { started, mode: g.modes.name, log: g.battle.log?.join(' ').slice(0, 200), weather: g.weather, result: g.battle.outcome?.result, before, after: g.party[0].tallies.winsRain }; })()`, 150000);
  // Twenty simulated minutes of the machine: how often does it rain?
  out.machine = await page.eval(`(() => { const W = window.wildbond.weatherSystem; W.force('clear', true); const seen = {}; for (let s = 0; s < 20 * 60; s += 1) { W.update(1, 'silverrun'); seen[W.state] = (seen[W.state] || 0) + 1; } return seen; })()`);
  out.errors = page.console.filter((l) => /error/i.test(l)).slice(0, 5);
  return out;
}
