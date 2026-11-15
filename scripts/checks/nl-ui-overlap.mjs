// NEXT-LEVEL plan U1-U4: nothing draws over a screen that owns the view. The quest/errand tracker
// is hidden with the egg prologue, the journal and a villager dialogue open and back after each
// closes; a notice raised as a dialogue opens waits for its end; no battle tip is on screen while
// a timing ring is live, and a tip queued during a ring is not marked seen until it is shown.
//   node scripts/browser.mjs scripts/checks/nl-ui-overlap.mjs
const OUT = process.env.WILDBOND_OUT || 'C:/Users/Arnav/AppData/Local/Temp/claude/audit';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLIP = { x: 0, y: 0, width: 1600, height: 755, scale: 0.75 };
const UI = `(() => { const g = window.wildbond; const vis = (el) => !!el && !el.hidden && getComputedStyle(el).display !== 'none' && getComputedStyle(el).visibility !== 'hidden';
  const h = g.battle.ui.help;
  return { tracker: vis(g.errands.el), trackerText: g.errands.el.textContent.length, notice: vis(document.querySelector('#ui > .notice')),
arrow: vis(g.errands.arrow), prologue: !g.prologue.el.hidden, journal: g.journal.active, dialogue: g.dialogue.active,
    ring: !g.battle.ui.ringEl.hidden, wheel: !!g.battle.ui.chooseResolve, tip: vis(h.card), tipText: h.card.textContent.slice(0, 40) }; })()`;
export default async function (page) {
  const shots = [];
  const shot = async (name) => { const f = `${OUT}/nl-ui-overlap-${name}.png`; await page.shot(f, CLIP); shots.push(f); };
  const ui = () => page.eval(UI);
  // The tracker follows on the next DRAWN frame, and a busy GPU can take a while to draw one.
  const settle = (hidden) => page.waitFor(`window.wildbond.errands.el.hidden === ${hidden}`, 3000).catch(() => {});
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  await page.waitFor('window.wildbond.prologue.active', 60000);
  await sleep(800);
  // U1: the egg prologue. Guidance Full, so the tracker would otherwise be up everywhere.
  await page.eval(`(() => { const g = window.wildbond; g.screens.settings.guidance = 'full'; g.screens.apply?.(); g.errands.refresh(); })()`);
  await sleep(300);
  const egg = await ui();
  await shot('01-egg');
  await page.eval(`(() => { const g = window.wildbond; g.prologue.choose(0); g.debug?.toggle?.(false);
    g.sky.hour = 11; g.weatherSystem.force('clear', true); g.sky.refreshEnvironment(); g.flags.tipsSeen = {};
    window.__tap = (code) => { window.dispatchEvent(new KeyboardEvent('keydown', { code })); setTimeout(() => window.dispatchEvent(new KeyboardEvent('keyup', { code })), 60); }; })()`);
  await page.waitFor('window.wildbond.party.length > 0', 60000);
  await sleep(2500);
  const afterEgg = await ui();
  // U2: the journal.
  await page.eval(`(() => { const g = window.wildbond; g.party.push(g.roster.create('pebblehorn', 7), g.roster.create('rillfin', 6)); g.journal.open(); g.journal.setTab('party'); })()`);
  await sleep(600);
  await settle(true);
  const journal = await ui();
  await shot('02-journal-party');
  await page.eval(`window.wildbond.journal.close()`);
  await sleep(400);
  await settle(false);
  const afterJournal = await ui();
  // U3: a villager with an errand to give - talking raises the "New errand" notice as the close-up opens.
  await page.eval(`(() => { const g = window.wildbond, n = g.villagers.list.find((x) => x.spec.id === 'innkeeper'); const p = n.built.group.position;
    const f = n.rest, x = p.x + Math.sin(f) * 1.6, z = p.z + Math.cos(f) * 1.6;
    g.player.placeAt(new g.THREE.Vector3(x, g.field.heightAt(x, z), z), f + Math.PI); g.player.cam.yaw = f; g.player.cam.initialised = false; })()`);
  await sleep(1500);
  await page.eval(`window.__tap('KeyE')`);
  await page.waitFor('window.wildbond.dialogue.active', 10000);
  await sleep(1800);
  await settle(true);
  const dialogue = await ui();
  await shot('03-dialogue');
  await page.eval(`window.__tap('Escape')`);
  await sleep(700);
  await settle(false);
  const afterDialogue = await ui();
  // U4: battle. Sampled every 60 ms from the first wheel to the second: a tip may show with the
  // wheel, never with a ring; tips queued by the ring stay unseen until the next wheel shows them.
  await page.eval(`(() => { const g = window.wildbond; g.battle.autoChoose = null; g.battle.autoGrade = null; g.debugBattle('bramblehog', 6); })()`);
  await page.waitFor('window.wildbond.battle.ui.chooseResolve', 30000);
  await sleep(1200);
  const wheel = await ui();
  await shot('04a-battle-wheel');
  await page.eval(`(() => { const g = window.wildbond; const ui = g.battle.ui; const h = ui.help; const vis = (el) => !el.hidden && getComputedStyle(el).display !== 'none';
    const s = window.__ov = { samples: 0, ringSamples: 0, tipWithRing: 0, tipWithoutWheel: 0, unseenQueued: true, queuedDuringRing: [] };
    s.timer = setInterval(() => { s.samples += 1; const ring = !ui.ringEl.hidden; const tip = vis(h.card);
      if (ring) { s.ringSamples += 1; if (tip) s.tipWithRing += 1;
        for (const t of h.queue) { if (!s.queuedDuringRing.includes(t.id)) s.queuedDuringRing.push(t.id); if (g.flags.tipsSeen?.[t.id]) s.unseenQueued = false; } }
      if (tip && !ui.chooseResolve) s.tipWithoutWheel += 1; }, 60);
    ui.commitBasic(); })()`);
  await page.waitFor('!window.wildbond.battle.ui.ringEl.hidden', 15000);
  await sleep(250);
  const ring = await ui();
  await shot('04b-battle-ring');
  await page.waitFor('window.wildbond.battle.ui.chooseResolve || window.wildbond.modes.name !== "battle"', 40000);
  await sleep(700);
  const wheel2 = await ui();
  await shot('04c-battle-wheel2');
  const sampled = await page.eval(`(() => { const s = window.__ov; clearInterval(s.timer); const g = window.wildbond;
    return { ...s, timer: undefined, shown: [...g.battle.ui.help.shown], seen: Object.keys(g.flags.tipsSeen ?? {}) }; })()`);
  // Leave the battle, and see the tracker return in the world.
  await page.eval(`(() => { const g = window.wildbond; g.battle.autoGrade = 'perfect'; g.battle.autoChoose = (o) => ({ kind: 'move', moveId: o.basic.id }); if (g.battle.ui.chooseResolve) g.battle.ui.commitBasic(); })()`);
  await page.waitFor('window.wildbond.modes.name === "explore"', 120000).catch(() => {});
  await sleep(1500);
  const afterBattle = await ui();
  const checks = {
    u1_hiddenWithEgg: egg.prologue && !egg.tracker,
    u1_backAfterEgg: !afterEgg.prologue && afterEgg.tracker && afterEgg.trackerText > 0,
    u2_hiddenWithJournal: journal.journal && !journal.tracker && !journal.arrow,
    u2_backAfterJournal: afterJournal.tracker,
    u3_hiddenWithDialogue: dialogue.dialogue && !dialogue.tracker && !dialogue.notice,
    u3_backAfterDialogue: afterDialogue.tracker && afterDialogue.notice,
    u4_tipWithWheel: wheel.wheel && wheel.tip,
    u4_noTipWithRing: ring.ring && !ring.tip && sampled.ringSamples > 0 && sampled.tipWithRing === 0 && sampled.tipWithoutWheel === 0,
    u4_queuedStayUnseen: sampled.queuedDuringRing.length > 0 && sampled.unseenQueued,
    u4_seenMatchesShown: sampled.seen.length === sampled.shown.length && sampled.seen.every((id) => sampled.shown.includes(id)),
    u4_tipBackAtWheel: !wheel2.wheel || wheel2.tip,
    battle_trackerHidden: !wheel.tracker && !ring.tracker,
    battle_trackerBack: afterBattle.tracker,
  };
  const pass = Object.values(checks).every(Boolean);
  return { pass, checks, egg, afterEgg, journal, afterJournal, dialogue, afterDialogue, wheel, ring, wheel2, sampled, afterBattle, shots,
    errors: page.console.filter((l) => /error/i.test(l)).slice(0, 8) };
}
