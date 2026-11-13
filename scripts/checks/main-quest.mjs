// Main quest: walks the flags through every step (egg -> three gates -> shrine -> Vaelgrim) and
// checks the tracker, the journal's Quest tab, the objective arrow (errand vs quest, and the
// journal's "point the arrow here" toggle) and the map, with a screenshot per stage.
//   node scripts/browser.mjs scripts/checks/main-quest.mjs
const OUT = process.env.WILDBOND_OUT || 'C:/Users/Arnav/AppData/Local/Temp/claude/audit';
const TAG = process.env.WILDBOND_TAG || 'quest';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLIP = { x: 0, y: 0, width: 1600, height: 755, scale: 0.5 };
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  const read = () => page.eval(`(() => { const g = window.wildbond; const t = document.querySelector('#ui > .errands');
    const o = g.errands.objective(g.player.position); const m = g.quest.mapMark();
    return { step: g.quest.current()?.id ?? null, tracker: t.hidden ? '' : t.textContent.trim().replace(/\\s+/g, ' '), arrow: o?.label ?? null, mark: m && [Math.round(m.x), Math.round(m.z)] }; })()`);
  const stages = {};
  await sleep(1500);
  stages.egg = await read();
  await page.shot(`${OUT}/${TAG}-0-egg.png`, CLIP);
  // Cinderlet (fire): the Bramble Gate is the gate it can open, so it comes first.
  await page.eval(`(() => { const g = window.wildbond; g.prologue.choose(0); g.screens.settings.guidance = 'full'; g.screens.apply(); g.weatherSystem.force('clear', true); g.sky.hour = 11; g.sky.refreshEnvironment(); })()`);
  await sleep(2500);
  stages.hatched = await read();
  await page.shot(`${OUT}/${TAG}-1-hatched.png`, CLIP);
  const steps = [['brambles', 'g.flags.gates = { ...(g.flags.gates || {}), brambles: true }'],
    ['boulders', 'g.flags.gates.boulders = true'],
    ['gustbridge', 'g.flags.gates.gustbridge = true; g.player.placeAt(new g.THREE.Vector3(116, g.field.heightAt(116, -130), -130), Math.PI)'],
    ['shrine', 'g.player.placeAt(new g.THREE.Vector3(110, g.field.heightAt(110, -184), -184), Math.PI)'],
    ['vaelgrim', 'g.flags.guardianCalmed = true']];
  for (const [i, [name, js]] of steps.entries()) {
    await page.eval(`(() => { const g = window.wildbond; ${js}; g.errands.refresh(); })()`);
    await sleep(1500);
    stages[name] = await read();
    await page.shot(`${OUT}/${TAG}-${i + 2}-${name}-done.png`, CLIP);
  }
  stages.shrineFlag = await page.eval('!!window.wildbond.flags.shrineReached');
  // Arrow choice: an errand nearer than the quest wins, until the journal tracks the quest.
  await page.eval(`(() => { const g = window.wildbond; g.flags.guardianCalmed = false; g.flags.shrineReached = false; g.flags.gates = {};
    g.flags.errands = { ink: 'active' }; const [cx, cz] = g.errands.fetch.goal.at; g.player.placeAt(new g.THREE.Vector3(cx + 25, g.field.heightAt(cx + 25, cz), cz), 0); g.errands.refresh(); })()`);
  await sleep(1200);
  const arrow = { nearest: (await read()).arrow };
  await page.eval(`(() => { const g = window.wildbond; g.journal.open(); g.journal.setTab('quest'); })()`);
  await sleep(500);
  await page.shot(`${OUT}/${TAG}-journal.png`, CLIP);
  await page.eval(`(() => { const g = window.wildbond; g.journal.act('track'); })()`);
  await sleep(300);
  await page.shot(`${OUT}/${TAG}-journal-tracked.png`, CLIP);
  await page.eval('window.wildbond.journal.close()');
  await sleep(800);
  arrow.tracked = (await read()).arrow;
  arrow.flag = await page.eval('window.wildbond.flags.questTracked');
  // The map: one gate open, two waystones attuned, an errand goal, the quest star, the player.
  await page.eval(`(() => { const g = window.wildbond; g.journal.act('track'); g.flags.gates = { brambles: true }; g.flags.waystones = { emberwick: true, sunmeadow: true };
    g.player.placeAt(new g.THREE.Vector3(30, g.field.heightAt(30, 140), 140), Math.PI / 2); })()`);
  await sleep(800);
  const t0 = await page.eval('performance.now()');
  await page.eval('window.wildbond.screens.openMap()');
  const firstMs = Math.round(await page.eval('performance.now()') - t0);
  await sleep(500);
  await page.shot(`${OUT}/${TAG}-map.png`, CLIP);
  await page.eval('window.wildbond.screens.show(null)');
  const t1 = await page.eval('performance.now()');
  await page.eval('window.wildbond.screens.openMap()');
  const againMs = Math.round(await page.eval('performance.now()') - t1);
  await page.eval('window.wildbond.screens.show(null)');
  const want = ['hatch|null', 'brambles', 'boulders', 'gustbridge', 'shrine', 'vaelgrim', null];
  const order = [stages.egg.step, stages.hatched.step, stages.brambles.step, stages.boulders.step, stages.gustbridge.step, stages.shrine.step, stages.vaelgrim.step];
  return {
    pass: order[1] === 'brambles' && order[2] === 'boulders' && order[3] === 'gustbridge' && order[4] === 'shrine' && order[5] === 'vaelgrim' && order[6] === null
      && stages.shrineFlag && arrow.tracked !== arrow.nearest && arrow.flag === true,
    order, want, stages, arrow, map: { firstMs, againMs },
    errors: page.console.filter((l) => /error/i.test(l)).slice(0, 5),
  };
}
