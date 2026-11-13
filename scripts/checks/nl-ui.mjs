// NEXT-LEVEL plan, track 3 evidence (read-only): one screenshot of every UI surface, at full
// resolution, in a fixed game state so defects can be cited by file. No pass/fail.
//   node scripts/browser.mjs scripts/checks/nl-ui.mjs
const OUT = process.env.WILDBOND_OUT || 'C:/Users/Arnav/AppData/Local/Temp/claude/audit';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLIP = { x: 0, y: 0, width: 1600, height: 755, scale: 0.75 };
export default async function (page) {
  const shots = [];
  const shot = async (name) => { const f = `${OUT}/nl-ui-${name}.png`; await page.shot(f, CLIP); shots.push(f); };
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.waitFor('window.wildbond.prologue.active', 60000).catch(() => {});
  await sleep(800);
  await shot('01-egg');
  await page.eval(`(() => { const g = window.wildbond; g.prologue.choose(0); g.debug?.toggle?.(false);
    g.sky.hour = 11; g.weatherSystem.force('clear', true); g.sky.refreshEnvironment();
    window.__tap = (code) => { window.dispatchEvent(new KeyboardEvent('keydown', { code })); setTimeout(() => window.dispatchEvent(new KeyboardEvent('keyup', { code })), 60); }; })()`);
  await page.waitFor('window.wildbond.party.length > 0', 60000);
  await sleep(2500);
  await shot('02-hud-first-seconds');
  // A fuller save state: a party of three, some seen/caught, one errand active.
  await page.eval(`(() => { const g = window.wildbond; g.party.push(g.roster.create('pebblehorn', 7), g.roster.create('rillfin', 6));
    g.storage?.push?.(g.roster.create('thistlewisp', 3)); })()`);
  // HUD beside a villager with an errand (prompt + marks + tracker).
  await page.eval(`(() => { const g = window.wildbond, n = g.villagers.list.find((x) => x.spec.id === 'innkeeper'); const p = n.built.group.position;
    const f = n.rest, x = p.x + Math.sin(f) * 1.6, z = p.z + Math.cos(f) * 1.6;
    g.player.placeAt(new g.THREE.Vector3(x, g.field.heightAt(x, z), z), f + Math.PI); g.player.cam.yaw = f; g.player.cam.initialised = false; })()`);
  await sleep(1500);
  await shot('03-hud-villager');
  await page.eval(`window.__tap('KeyE')`); await sleep(1800);
  await shot('04-dialogue');
  await page.eval(`window.__tap('Escape')`); await sleep(600);
  // Gate prompt: the Bramble Gate from the road, with a fire creature in the party.
  await page.eval(`(() => { const g = window.wildbond; const x = -64, z = 60; g.player.placeAt(new g.THREE.Vector3(x, g.field.heightAt(x, z), z), -Math.PI / 2); g.player.cam.yaw = Math.PI / 2; g.player.cam.initialised = false; })()`);
  await sleep(2500); await shot('04b-gate-prompt');
  // Open meadow at dusk: what the HUD says about time, party and nearby creatures.
  await page.eval(`(() => { const g = window.wildbond; const x = 150, z = 110; g.sky.hour = 18.6; g.sky.refreshEnvironment(); g.player.placeAt(new g.THREE.Vector3(x, g.field.heightAt(x, z), z), Math.PI); g.player.cam.initialised = false; })()`);
  await sleep(6000); await shot('04c-hud-meadow-dusk');
  await page.eval(`(() => { const g = window.wildbond; g.sky.hour = 11; g.sky.refreshEnvironment(); })()`);
  // Pause, settings, map, journal tabs.
  await page.eval(`window.wildbond.screens.pause()`); await sleep(500); await shot('05-pause');
  await page.eval(`window.wildbond.screens.openSettings('pause')`); await sleep(500); await shot('06-settings-top');
  await page.eval(`(() => { const el = document.querySelector('.settings, [class*=settings]'); const sc = [...document.querySelectorAll('*')].find((e) => e.scrollHeight > e.clientHeight + 40 && getComputedStyle(e).overflowY !== 'visible' && e.closest('[data-mode]')); if (sc) sc.scrollTop = sc.scrollHeight; })()`);
  await sleep(400); await shot('07-settings-bottom');
  await page.eval(`window.wildbond.screens.show(null); window.wildbond.screens.openMap()`); await sleep(900); await shot('08-map');
  await page.eval(`window.wildbond.screens.show(null)`); await sleep(300);
  for (const tab of ['party', 'storage', 'creatures', 'quest', 'battle']) {
    await page.eval(`(() => { const j = window.wildbond.journal; if (!j.active && !j.el?.hidden === false) j.open(); j.open(); j.setTab('${tab}'); })()`);
    await sleep(600); await shot(`09-journal-${tab}`);
  }
  await page.eval(`window.wildbond.journal.close()`); await sleep(300);
  // Battle: the wheel waiting for a choice, the timing ring, a brace, and the seal throw.
  await page.eval(`(() => { const g = window.wildbond; g.cards = Math.max(g.cards ?? 0, 4); g.battle.autoChoose = null; g.battle.autoGrade = null; g.debugBattle('bramblehog', 6); })()`);
  await page.waitFor('window.wildbond.battle.ui.chooseResolve', 30000);
  await sleep(1200); await shot('10-battle-wheel');
  await page.eval(`window.wildbond.battle.ui.select?.(1)`); await sleep(500); await shot('11-battle-wheel-move-info');
  await page.eval(`window.wildbond.battle.ui.commitBasic()`);
  await sleep(450); await shot('12-battle-ring');
  await page.waitFor('window.wildbond.battle.ui.chooseResolve', 30000).catch(() => {});
  await sleep(600); await shot('13-battle-turn2');
  await page.eval(`window.__tap('KeyR')`); await sleep(700); await shot('14-battle-party');
  await page.eval(`window.__tap('Escape')`); await sleep(400);
  await page.eval(`window.wildbond.battle.ui.commitSeal()`); await sleep(700); await shot('15-battle-seal');
  await sleep(6000); await shot('16-battle-after-seal');
  const state = await page.eval(`({ mode: window.wildbond.modes.name, party: window.wildbond.party.length })`);
  return { shots, state, errors: page.console.filter((l) => /error/i.test(l)).slice(0, 8) };
}
