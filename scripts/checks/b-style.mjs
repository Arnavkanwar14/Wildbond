// Phase B check: boots clean, shader counts stay flat, budget holds, and screenshots of the
// lineup (with a cottage behind), a creature close-up, the apprentice and the village vista.
//   node scripts/browser.mjs scripts/checks/b-style.mjs
const OUT = process.env.WILDBOND_OUT || 'C:/Users/bifro/AppData/Local/Temp/claude/C--Users-bifro-OneDrive-Desktop-LegionFanController/1a539463-1f73-42e8-90d2-e767f8806d81/scratchpad';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const WIDE = { x: 0, y: 0, width: 1600, height: 755, scale: 0.55 };
const CLOSE = { x: 450, y: 97, width: 700, height: 560, scale: 0.7 };

export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.loop', 120000);
  const out = {};
  await page.eval(`(async () => {
    const g = window.wildbond; g.loop.stop(); g.debug.toggle(false);
    if (g.prologue.active) g.prologue.choose(2);
    window.__frame = async () => { for (let k = 0; k < 3; k += 1) { g.grass.update(g.gfx.camera.position, g.sky.sunDir, g.gfx.camera.getWorldDirection(new g.THREE.Vector3())); g.gfx.render(); await g.gfx.renderer.backend.device.queue.onSubmittedWorkDone(); } };
    window.__hour = (h) => { g.sky.hour = h; g.sky.update(g.gfx.camera.position); g.sky.refreshEnvironment(); g.village.update(0, g.sky.isNight); g.gfx.grade.snap('emberwick'); };
  })()`, 60000);

  // Apprentice from its own follow camera, golden hour.
  await page.eval('(async () => { const g = window.wildbond; g.flying = false; window.__hour(17.3); g.player.render(1, 1 / 60, false); await window.__frame(); })()', 60000);
  await sleep(300);
  await page.shot(`${OUT}/b-apprentice.png`, WIDE);

  // Village vista.
  await page.eval(`(async () => { const g = window.wildbond; const V = g.THREE.Vector3; g.flying = true;
    g.fly.lookFrom(new V(40, g.field.heightAt(40, 190) + 9, 190), new V(10, g.field.heightAt(10, 120) + 3, 120)); window.__hour(17.3); await window.__frame(); })()`, 60000);
  await sleep(300);
  await page.shot(`${OUT}/b-vista.png`, WIDE);

  // Lineup overview and close-ups.
  await page.eval('(async () => { const g = window.wildbond; g.lineup.toggle(); window.__hour(17.3); g.lineup.update(1 / 60, g.gfx.camera); await window.__frame(); })()', 120000);
  await sleep(300);
  await page.shot(`${OUT}/b-lineup.png`, WIDE);
  for (const i of [0, 2, 7, 11]) {
    await page.eval(`(async () => { const g = window.wildbond; g.lineup.focus(${i}); g.lineup.update(1 / 60, g.gfx.camera); await window.__frame(); })()`, 60000);
    await sleep(250);
    await page.shot(`${OUT}/b-focus-${i}.png`, CLOSE);
  }
  await page.eval('window.wildbond.lineup.toggle()');

  out.bench = await page.eval(`(async () => { const g = window.wildbond; const V = g.THREE.Vector3;
    g.fly.lookFrom(new V(40, g.field.heightAt(40, 190) + 9, 190), new V(10, g.field.heightAt(10, 120) + 3, 120)); window.__hour(10);
    await g.bench(10); return g.bench(80); })()`, 120000);
  out.programs = await page.eval('(() => { const p = window.wildbond.gfx.renderer._pipelines; return { vertex: p.programs.vertex.size, fragment: p.programs.fragment.size, pipelines: p.caches.size }; })()');
  out.errors = [...new Set(page.console.filter((l) => /error|exception/i.test(l)).map((l) => l.slice(0, 220)))].slice(0, 6);
  return out;
}
