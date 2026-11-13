// POLISH2 item 3: the Guidance setting. Light (the default): no arrow until the journal tracks
// the quest, then one without a distance; villager marks only within markers.lightRadius; a
// villager's nudge once the step has lasted quest.nudgeAfter seconds (fast-forwarded through
// game.playSeconds), only once, and kept in the journal. Off: no marks, arrow or tracker.
// Full is today's behaviour: main-quest.mjs and errand-marks.mjs run at Full.
//   node scripts/browser.mjs scripts/checks/p2-guidance.mjs
const OUT = process.env.WILDBOND_OUT || 'C:/Users/Arnav/AppData/Local/Temp/claude/audit';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLIP = { x: 0, y: 0, width: 1600, height: 755, scale: 0.5 };
export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.eval(`(() => { const g = window.wildbond; if (g.prologue.active) g.prologue.choose(2); g.debug?.toggle?.(false);
    g.sky.hour = 11; g.weatherSystem.force('clear', true); g.sky.refreshEnvironment();
    window.__notes = []; const n = g.notify.bind(g); g.notify = (t, s) => { window.__notes.push(t); return n(t, s); }; })()`);
  await page.waitFor('window.wildbond.party.length > 0', 60000);
  await sleep(1500);
  const level0 = await page.eval('window.wildbond.screens.settings.guidance');
  const R = await page.eval(`(async () => (await import('/data/errands.json')).default.markers)()`);
  // Stand d metres from Marra (her errand is unoffered, so she carries a '!').
  const at = async (d) => {
    await page.eval(`(() => { const g = window.wildbond, n = g.villagers.list.find((x) => x.spec.id === 'innkeeper'); const p = n.built.group.position;
      const f = n.rest, x = p.x + Math.sin(f) * ${d}, z = p.z + Math.cos(f) * ${d};
      g.player.placeAt(new g.THREE.Vector3(x, g.field.heightAt(x, z), z), f + Math.PI); g.player.cam.yaw = f; g.player.cam.initialised = false; })()`);
    await sleep(900);
    return page.eval(`(() => { const g = window.wildbond, e = g.errands; const m = e.marks.find((k) => k.n.spec.id === 'innkeeper');
      return { mark: !m.el.hidden, arrow: !e.arrow.hidden, label: e.arrow.lastChild.textContent, tracker: !e.el.hidden }; })()`);
  };
  const light = { near: await at(R.lightRadius - 6), far: await at(R.lightRadius + 10) };
  await page.shot(`${OUT}/p2-guidance-light.png`, CLIP);
  await page.eval(`(() => { const g = window.wildbond; g.flags.questTracked = true; })()`);
  light.tracked = await at(R.lightRadius + 10);
  await page.eval(`(() => { const g = window.wildbond; g.flags.questTracked = false; })()`);
  // Nudge: fast-forward play time on the current step.
  const nudge = await page.eval(`(async () => { const g = window.wildbond, sleep = (ms) => new Promise((r) => setTimeout(r, ms)); const q = (await import('/data/quests.json')).default;
    const step = g.quest.current(); window.__notes = []; await sleep(300); const before = window.__notes.length;
    g.playSeconds += q.nudgeAfter + 5; await sleep(400);
    const shown = window.__notes.filter((t) => t === step.nudge).length;
    g.playSeconds += q.nudgeAfter + 5; await sleep(400);
    const again = window.__notes.filter((t) => t === step.nudge).length;
    g.journal.open(); g.journal.setTab?.('quest'); await sleep(300);
    const inJournal = [...document.querySelectorAll('.jr-nudge')].some((el) => el.textContent === step.nudge); g.journal.close();
    return { step: step.id, before, shown, again, inJournal, saved: !!g.flags.nudges?.[step.id] }; })()`);
  // Off.
  await page.eval(`(() => { const g = window.wildbond; g.screens.settings.guidance = 'off'; g.screens.apply(); })()`);
  const off = await at(R.lightRadius - 6);
  await page.eval(`(() => { const g = window.wildbond; g.flags.questTracked = true; })()`);
  off.tracked = await at(R.lightRadius + 10);
  await page.eval(`(() => { const g = window.wildbond; g.flags.questTracked = false; g.screens.settings.guidance = 'full'; g.screens.apply(); })()`);
  const full = await at(R.lightRadius + 10);
  await page.eval(`(() => { const g = window.wildbond; g.screens.settings.guidance = 'light'; g.screens.apply(); })()`);
  const pass = level0 === 'light' && light.near.mark && !light.far.mark && !light.near.arrow && !light.far.arrow && light.near.tracker
    && light.tracked.arrow && !/\d+ m$/.test(light.tracked.label)
    && nudge.shown === 1 && nudge.again === 1 && nudge.inJournal && nudge.saved
    && !off.mark && !off.arrow && !off.tracker && !off.tracked.arrow
    && full.mark && full.arrow && / m$/.test(full.label);
  return { pass, level0, light, nudge, off, full, shot: `${OUT}/p2-guidance-light.png`, errors: page.console.filter((l) => /error/i.test(l)).slice(0, 5) };
}
