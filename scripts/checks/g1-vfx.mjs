// G1 move signatures: fire each move type's signature on the foe in a staged battle and shoot it
// mid-effect; a Perfect strike's camera cut must move the camera >= 1 m off the anchor.
const OUT = process.env.WILDBOND_OUT || 'C:/Users/bifro/AppData/Local/Temp/claude/audit';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLIP = { x: 0, y: 0, width: 1600, height: 755, scale: 0.5 };
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  const p0 = await page.eval(`(async () => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2); g.debug.toggle(false); g.sky.hour = 17.5;
    const V = g.THREE.Vector3; g.player.placeAt(new V(150, g.field.heightAt(150, 110), 110), Math.PI);
    g.battle.autoGrade = null; g.battle.autoChoose = null; await g.debugBattle('mosstusk', 4);
    return g.gfx.renderer._pipelines.programs.vertex.size; })()`, 60000);
  await sleep(4000);
  const out = {};
  for (const type of ['fire', 'water', 'grass', 'wind', 'earth', 'origin', 'void']) {
    await page.eval(`(() => { const g = window.wildbond; const a = g.battle.arena; const at = a.point('foe', 0.55);
      g.battle.vfx.burst(at, '${type}', 26); g.battle.vfx.signature(at, a.point('foe', 0), '${type}', a.point('ally', 0.55), 1.5); g.battle.vfx.flashAt(at, '#ffffff'); })()`);
    await sleep(260); await page.shot(`${OUT}/g1-${type}.png`, CLIP); await sleep(900);
  }
  out.cut = await page.eval(`(async () => { const g = window.wildbond; const a = g.battle.arena; const base = g.gfx.camera.position.clone(); a.cut('ally', 0.75);
    let most = 0; const t0 = performance.now(); while (performance.now() - t0 < 700) { await new Promise((r) => requestAnimationFrame(r)); most = Math.max(most, g.gfx.camera.position.distanceTo(base)); } return +most.toFixed(2); })()`);
  await page.eval(`(() => { const g = window.wildbond; g.battle.arena.cut('ally', 0.75); })()`); await sleep(300); await page.shot(`${OUT}/g1-cut.png`, CLIP);
  out.newPrograms = (await page.eval('window.wildbond.gfx.renderer._pipelines.programs.vertex.size')) - p0;
  out.errors = page.console.filter((l) => /error/i.test(l)).slice(0, 5);
  return out;
}
