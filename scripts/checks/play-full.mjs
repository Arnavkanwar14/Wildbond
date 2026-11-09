// A whole playthrough driven by game actions, exercising what a player actually touches:
// hatching, a wild creature walked into, both battle openings, sealing, switching, Surges,
// both evolution branches of the starter line and its final form, resting, saving, waystone
// travel, all three errands, talking, the journal, the gates and the Guardian.
//
//   EGG=0|1|2 BRANCH=a|b node scripts/browser.mjs scripts/checks/play-full.mjs
//
// BRANCH a is each starter's rarer condition (rain / Mossglen / night), b the common one (type
// share, or never fainting). Anything that looks wrong is pushed to `issues` instead of throwing,
// so a single run reports every problem it met.
const OUT = process.env.WILDBOND_OUT || 'C:/Users/Arnav/AppData/Local/Temp/claude/audit';
const EGG = Number(process.env.EGG || 0);
const BRANCH = (process.env.BRANCH || 'a').toLowerCase();
const CLIP = { x: 0, y: 0, width: 1600, height: 755, scale: 0.5 };

const PLAN = [
  {
    starter: 'cinderlet', type: 'fire',
    a: { to: 'scaldrin', how: 'rain' }, b: { to: 'embercoil', how: 'type' },
    finalA: { to: 'thermarch', how: 'rain' }, finalB: { to: 'salamagnus', how: 'type' },
  },
  {
    starter: 'tuskit', type: 'earth',
    a: { to: 'mosstusk', how: 'mossglen' }, b: { to: 'boulderhide', how: 'type' },
    finalA: { to: 'zaratusk', how: 'mossglen' }, finalB: { to: 'airadon', how: 'perfect' },
  },
  {
    starter: 'zephling', type: 'wind',
    a: { to: 'duskmaw', how: 'night' }, b: { to: 'galefang', how: 'type' },
    finalA: { to: 'lunavore', how: 'night' }, finalB: { to: 'zenithowl', how: 'type' },
  },
][EGG];

export default async function (page) {
  await page.waitFor('window.wildbond && window.wildbond.timings && window.wildbond.timings.warm !== undefined', 300000);
  // The egg screen opens at the very end of boot, after the warm-up. Prologue.choose() returns
  // silently if it is not open yet, which leaves the whole game frozen behind the screen with no
  // party - the first version of this check measured nothing for ten minutes because of it.
  await page.waitFor('window.wildbond.prologue.active', 120000);
  await page.eval(`(() => {
    const g = window.wildbond;
    const V = g.THREE.Vector3;
    const S = window.__play = {
      plan: ${JSON.stringify(PLAN)}, type: ${JSON.stringify(PLAN.type)}, branch: ${JSON.stringify(BRANCH)},
      t0: g.loop.time, fights: 0, log: [], issues: [],
    };
    // A reload (HMR, or the Quit screen) would swap window.wildbond for a fresh game with no
    // party, and every phase after it would be measuring nothing. Serve the check with
    // WILDBOND_NO_HMR=1; this notices if it happens anyway.
    S.bootLoop = g.loop;
    S.alive = () => {
      if (window.wildbond.loop !== S.bootLoop) { S.issue('the page reloaded mid-run; the rest of this run is void'); return false; }
      if (!window.wildbond.party.length) { S.issue('the party is empty mid-run'); return false; }
      return true;
    };
    S.note = (text) => { S.log.push(text); };
    S.issue = (text) => { S.issues.push(text); S.log.push('ISSUE ' + text); };
    S.lastParty = g.party.length;
    S.run = async (secs, until = () => false) => {
      const end = g.loop.time + secs;
      while (g.loop.time < end && !until()) {
        g.loop.advance(0.1, { render: false });
        // The party changing size is the kind of thing that goes unnoticed until a later phase
        // reads party[0] and finds nothing; log every change with the mode it happened in.
        if (g.party.length !== S.lastParty) {
          S.note('party ' + S.lastParty + ' -> ' + g.party.length + ' in mode ' + g.modes.name);
          S.lastParty = g.party.length;
        }
        await new Promise((r) => setTimeout(r, 0));
      }
      return until();
    };
    /** Keeps a run going after the party has gone missing, so later phases still get tested. */
    S.hatched = false;
    S.ensureParty = () => {
      if (!S.hatched || g.party.length) return true;
      S.issue('the party was empty at the start of a phase; refilled so the run continues');
      g.party.push(g.roster.create(S.plan.starter, 14));
      g.companion.setSpecies(S.plan.starter);
      S.lastParty = g.party.length;
      return false;
    };
    S.go = (x, z, tx = x, tz = z + 1) => { g.player.placeAt(new V(x, g.field.heightAt(x, z), z), Math.atan2(tx - x, tz - z)); };
    S.press = async (code) => {
      window.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true }));
      await S.run(0.2);
      window.dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true }));
      await S.run(0.2);
    };
    /** Holds a movement key while the simulation runs, so the apprentice actually walks. */
    S.walk = async (code, secs, until = () => false) => {
      g.player.cam.yaw = g.player.facing + Math.PI;   // forward is camera-relative
      window.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true }));
      const done = await S.run(secs, until);
      window.dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true }));
      return done;
    };
    S.lead = () => g.party[0];
    S.zone = () => g.field.zoneAt(g.player.position.x, g.player.position.z)?.id ?? null;
    S.night = (on) => { g.sky.hour = on ? 23 : 12; g.sky.update(g.player.position); };
    S.rain = (on) => { g.weatherSystem.force(on ? 'rain' : 'clear', true); g.weatherSystem.update(0.1, S.zone()); };
    S.maxHp = (m) => g.roster.stats(m).hp;
    // The strongest move it can pay Focus for (chains count every hit); the free Strike otherwise.
    S.best = (o) => [...o.moves, o.basic].filter((m) => m && m.affordable)
      .sort((x, y) => y.power * (y.hits || 1) * y.multiplier - x.power * (x.hits || 1) * x.multiplier)[0];

    /** One fight at the apprentice's feet, played to the end by the real battle mode. */
    S.fight = async (speciesId, level, opt = {}) => {
      if (!S.alive()) return 'void';
      // When a creature has earned two paths the battle asks which one; a run takes the branch
      // it is testing (src/battle/controller.js autoEvolve).
      g.battle.autoEvolve = opt.evolveTo || null;
      // A weather spell runs out after a few minutes and the hour turns; a branch that needs rain
      // or night wants it at the moment the battle starts, not when the phase began.
      if (opt.weather) S.rain(opt.weather === 'rain');
      if (opt.night) S.night(true);
      const b = g.battle;
      b.outcome = null;
      b.autoGrade = opt.grade || 'resonant';
      let swapLeft = opt.swap ? 1 : 0;
      let surgeLeft = opt.surge ? 1 : 0;
      b.autoChoose = (o, battle) => {
        if (swapLeft > 0) {
          swapLeft -= 1;
          const s = o.switches.find((x) => x.available);
          if (s) return { kind: 'switch', index: s.index };
        }
        const share = battle.foe.hp / S.maxHp(battle.foe);
        if (opt.seal && o.seal && o.seal.cards > 0 && share < 0.45) return { kind: 'seal' };
        if (surgeLeft > 0 && o.surge && o.surge.ready) { surgeLeft -= 1; return { kind: 'surge' }; }
        const can = [...o.moves, o.basic].filter((m) => m && m.affordable);
        const typed = opt.type ? can.filter((m) => g.roster.move(m.id).type === opt.type) : [];
        const list = typed.length ? typed : can;
        const by = (x, y) => y.power * (y.hits || 1) * y.multiplier - x.power * (x.hits || 1) * x.multiplier;
        // Going for a seal means softening it: the strongest move kills a wild creature outright
        // long before it is weak enough to seal (this is what a player does too).
        const sorted = [...list].sort(opt.seal && share >= 0.45 ? (x, y) => by(y, x) : by);
        return { kind: 'move', moveId: sorted[0].id };
      };
      const before = { species: S.lead().speciesId, level: S.lead().level, party: g.party.length };
      await g.debugBattle(speciesId, level, opt.opening || null);
      const ended = await S.run(300, () => g.modes.name === 'explore');
      if (!ended) S.issue('fight vs ' + speciesId + ' never returned to explore');
      S.fights += 1;
      const r = b.outcome?.result;
      const lead = S.lead();
      if (lead.speciesId !== before.species) S.note('EVOLVED ' + before.species + ' -> ' + lead.speciesId + ' at Lv ' + lead.level);
      if (g.party.length > before.party) S.note('SEALED ' + g.party[g.party.length - 1].speciesId);
      if (lead.level < before.level) S.issue('lead lost a level after ' + speciesId);
      if (g.party.length < before.party) S.issue('the party shrank from ' + before.party + ' to ' + g.party.length + ' after ' + speciesId + ':' + r);
      if (lead.hp > S.maxHp(lead)) S.issue('lead HP ' + lead.hp + ' above its max ' + S.maxHp(lead));
      if (lead.moves.length > g.roster.progression.maxMoves) S.issue(lead.speciesId + ' knows ' + lead.moves.length + ' moves');
      S.log.push(speciesId + '@' + level + ':' + r + ' lead ' + lead.speciesId + ' Lv ' + lead.level + (opt.opening ? ' (' + opt.opening + ')' : ''));
      if (!opt.keepHurt) g.rest();
      return r;
    };

    /** Fights until until() holds, or max fights are spent. */
    S.grind = async (max, until, pick, opt = {}) => {
      // alive() first: until() reads the lead, which is what goes missing when something is wrong.
      for (let i = 0; i < max; i += 1) {
        if (!S.alive() || until()) break;
        const lv = S.lead().level;
        await S.fight(pick(lv), Math.max(2, Math.min(opt.cap ?? 12, lv - (opt.under ?? 1))), opt);
      }
      return until();
    };

    /** Walks up to a villager and talks the whole conversation through. */
    S.talkTo = async (id) => {
      const n = g.villagers.list.find((x) => x.spec.id === id);
      if (!n) { S.issue('no villager ' + id); return null; }
      const p = n.built.group.position;
      S.go(p.x + 1.2, p.z + 1.2, p.x, p.z);
      await S.run(1.2);
      await S.press('KeyE');
      await S.run(0.3);
      if (g.dialogue.el.hidden) { S.issue('pressing E beside ' + id + ' opened no dialogue'); return null; }
      const lines = [];
      for (let i = 0; i < 12 && !g.dialogue.el.hidden; i += 1) {
        lines.push(g.dialogue.el.querySelector('.dl-line').textContent);
        await S.press('KeyE');
      }
      if (!g.dialogue.el.hidden) { S.issue('the ' + id + ' conversation would not close in 12 presses'); g.dialogue.close(); }
      await S.run(0.3);
      if (g.player.frozen) S.issue('the apprentice stayed frozen after talking to ' + id);
      return lines;
    };
  })()`);

  const out = { egg: EGG, branch: BRANCH, plan: PLAN, phases: {} };
  // A phase that throws records the throw and the state it left behind, so one run still reports
  // everything after it rather than dying on the first surprise.
  const ev = (body, ms = 900000) => page.eval(`(async () => {
    const g = window.wildbond; const S = window.__play;
    const state = () => ({ party: g.party.map((m) => m.speciesId + ' Lv ' + m.level), storage: g.storage.length, mode: g.modes.name });
    try { S.ensureParty(); ${body} } catch (e) { S.issue('phase threw: ' + (e && e.message)); return { threw: String(e && e.stack || e), ...state() }; }
  })()`, ms);

  // --- 1. hatching ------------------------------------------------------------------------------
  out.phases.hatch = await ev(`
    g.prologue.choose(${EGG});
    await S.run(2);
    S.hatched = true;
    const lead = S.lead();
    if (!lead) { S.issue('no party member after hatching'); return { ok: false }; }
    if (lead.speciesId !== S.plan.starter) S.issue('egg ${EGG} hatched ' + lead.speciesId + ', expected ' + S.plan.starter);
    if (!g.companion.built) S.issue('no companion in the world after hatching');
    if (g.companion.speciesId !== lead.speciesId) S.issue('companion is ' + g.companion.speciesId + ' but the lead is ' + lead.speciesId);
    S.go(142, 92, 150, 96);
    await S.run(1);
    return { species: lead.speciesId, level: lead.level, hp: lead.hp + '/' + S.maxHp(lead), cards: g.inventory.sealCards, zone: S.zone() };`);
  await page.shot(`${OUT}/play-${EGG}${BRANCH}-hatch.png`, CLIP);

  // --- 2. a wild creature walked into, then both openings ---------------------------------------
  out.phases.encounter = await ev(`
    const r = {};
    g.wild.enabled = true;
    // Contact at 1.9 m is what starts an encounter (behaviour.json engageDistance), and a
    // skittish creature backs away, so the apprentice has to walk into it.
    const spot = g.player.position.clone().add(new g.THREE.Vector3(Math.sin(g.player.facing), 0, Math.cos(g.player.facing)).multiplyScalar(6));
    spot.y = g.field.heightAt(spot.x, spot.z);
    g.wild.spawnAt('bramblehog', 3, spot);
    r.engaged = await S.walk('KeyW', 30, () => g.modes.name === 'battle');
    if (!r.engaged) S.issue('walking into a wild creature 6 m ahead started no encounter in 30 s');
    if (g.modes.name === 'battle') {
      g.battle.autoGrade = 'resonant';
      g.battle.autoChoose = (o) => ({ kind: 'move', moveId: S.best(o).id });
      await S.run(300, () => g.modes.name === 'explore');
      r.result = g.battle.outcome?.result;
      g.rest();
    }
    g.wild.enabled = false;
    for (const c of [...g.wild.creatures]) g.wild.remove(c);
    S.go(142, 92, 150, 96);
    await S.run(1);
    r.ambush = await S.fight('thistlewisp', 3, { opening: 'ambush' });
    r.charged = await S.fight('thistlewisp', 3, { opening: 'charged' });
    return { ...r, ...state() };`, 1200000);

  // --- 3. sealing, a party, switching, the journal -----------------------------------------------
  out.phases.party = await ev(`
    // The three gates each open for a creature of their type (fire, earth, wind), so the party
    // is built to cover them: without an earth creature the Boulder Gate simply never opens.
    // Catching three species with the starting six cards is a coin flip (each failed throw spends
    // one); the economy is tested in the errands phase, so stake this phase and count the
    // spending against the staked purse.
    g.inventory.sealCards += 10;
    const cards0 = g.inventory.sealCards;
    const want = { thistlewisp: 'wind', pebblehorn: 'earth', emberfly: 'fire' };
    for (const id of Object.keys(want)) {
      const has = () => g.party.some((m) => m.speciesId === id);
      await S.grind(10, has, () => id, { seal: true, cap: 99, under: 0 });
      if (!has()) S.issue('could not seal ' + id + ' (' + want[id] + ') in 10 attempts, ' + g.inventory.sealCards + ' cards left');
    }
    const r = {
      party: g.party.map((m) => m.speciesId + ' Lv ' + m.level),
      cards: g.inventory.sealCards, spent: cards0 - g.inventory.sealCards, caught: [...g.caught],
    };
    r.types = g.party.map((m) => g.roster.species(m.speciesId).type);
    if (g.party.length < 2) S.issue('sealing caught nothing');
    if (g.party.length > 1 && r.spent <= 0) S.issue('a creature was sealed without spending a card');
    for (const m of g.party) if (m.speciesId !== S.plan.starter && !g.caught.has(m.speciesId)) S.issue(m.speciesId + ' is in the party but not in caught');
    if (g.party.length > 1) r.swapFight = await S.fight('bramblehog', Math.max(2, S.lead().level - 2), { swap: true });
    g.journal.open();
    await S.run(0.4);
    const text = g.journal.el.textContent || '';
    // The journal never says "evolve": it says "Changes from level N" and lists each branch's
    // own label (data/evolution.json), so look for a label of the lead's real branches.
    const paths = (g.roster.evolutionProgress(S.lead())?.branches || []).map((b) => b.label);
    r.journal = {
      open: g.journal.active, chars: text.length, paths,
      showsEvolution: paths.length ? paths.some((l) => text.includes(l)) : /level/i.test(text),
      showsParty: g.party.every((m) => text.includes(g.roster.species(m.speciesId).name)),
    };
    await S.press('KeyJ');
    r.journal.closed = !g.journal.active;
    if (!r.journal.showsEvolution) S.issue('the journal shows no evolution path');
    if (!r.journal.showsParty) S.issue('the journal does not list every party creature');
    if (!r.journal.closed) S.issue('J did not close the journal');
    return { ...r, ...state() };`, 1800000);
  await page.shot(`${OUT}/play-${EGG}${BRANCH}-party.png`, CLIP);

  // --- 4. the first evolution, on the chosen branch ----------------------------------------------
  out.phases.evolve = await ev(`
    const want = S.plan[S.branch];
    const how = want.how;
    if (how === 'night') S.night(true);
    if (how === 'rain') S.rain(true);
    if (how === 'mossglen') { S.go(-150, 66); await S.run(1); }
    const r = { how, want: want.to, zone: S.zone(), period: g.wild.period(), weather: g.weather };
    if (how === 'night' && r.period !== 'night') S.issue('hour 23 reads as ' + r.period + ' to a battle');
    if (how === 'rain' && r.weather !== 'rain') S.issue('forced rain reads as ' + r.weather);
    if (how === 'mossglen' && r.zone !== 'mossglen') S.issue('the Mossglen centre reads as zone ' + r.zone);
    const opt = {
      evolveTo: want.to,
      cap: 13, under: 1, surge: true, type: how === 'type' ? S.type : null,
      grade: how === 'perfect' ? 'perfect' : 'resonant',
      weather: how === 'rain' ? 'rain' : null, night: how === 'night',
    };
    await S.grind(26, () => S.lead().speciesId !== S.plan.starter || S.lead().level >= 15,
      (lv) => (lv < 6 ? 'thistlewisp' : lv < 10 ? 'bramblehog' : 'pebblehorn'), opt);
    // At the level it needs, the next win is what evolves it.
    await S.grind(6, () => S.lead().speciesId !== S.plan.starter, () => 'pebblehorn', opt);
    r.lead = S.lead().speciesId;
    r.level = S.lead().level;
    r.moves = [...S.lead().moves];
    r.tallies = JSON.parse(JSON.stringify(S.lead().tallies));
    if (r.lead !== want.to) S.issue('branch ' + S.branch + ' gave ' + r.lead + ', expected ' + want.to);
    if (g.companion.speciesId !== r.lead) S.issue('the companion in the world is still ' + g.companion.speciesId + ' after evolving to ' + r.lead);
    return { ...r, ...state() };`, 2400000);
  await page.shot(`${OUT}/play-${EGG}${BRANCH}-evolved.png`, CLIP);

  // --- 5. the final form -------------------------------------------------------------------------
  out.phases.final = await ev(`
    const want = S.plan[S.branch === 'a' ? 'finalA' : 'finalB'];
    const lead = S.lead();
    const r = { want: want.to, how: want.how };
    // Levels are not what this stage tests; buy them, then earn the condition in real fights.
    for (let i = 0; i < 60 && lead.level < 25; i += 1) g.roster.gainXp(lead, g.roster.xpReward({ speciesId: 'cragmaw', level: 22 }) * 20);
    if (lead.level < 25) S.issue('gainXp stalled at Lv ' + lead.level);
    if (want.how === 'night') S.night(true);
    if (want.how === 'rain') S.rain(true);
    if (want.how === 'mossglen') { S.go(-150, 66); await S.run(1); }
    const opt = {
      evolveTo: want.to,
      cap: 16, under: 0, type: want.how === 'type' ? S.type : null,
      grade: want.how === 'perfect' ? 'perfect' : 'resonant',
      weather: want.how === 'rain' ? 'rain' : null, night: want.how === 'night',
    };
    await S.grind(30, () => S.lead().speciesId === want.to, () => 'cragmaw', opt);
    r.lead = S.lead().speciesId;
    r.level = S.lead().level;
    r.tallies = JSON.parse(JSON.stringify(S.lead().tallies));
    if (r.lead !== want.to) S.issue('final form: got ' + r.lead + ', expected ' + want.to + ' - ' + JSON.stringify(g.roster.evolutionProgress(S.lead())));
    S.night(false);
    S.rain(false);
    return { ...r, ...state() };`, 2400000);
  await page.shot(`${OUT}/play-${EGG}${BRANCH}-final.png`, CLIP);

  // --- 6. resting, saving, attuning and travelling ------------------------------------------------
  out.phases.rest = await ev(`
    const r = {};
    const hearth = g.restSpots.find((s) => s.kind !== 'waystone') || g.restSpots[0];
    S.go(hearth.x + 1, hearth.z + 1, hearth.x, hearth.z);
    await S.run(1);
    const lead = S.lead();
    lead.hp = Math.max(1, Math.floor(S.maxHp(lead) * 0.3));
    lead.status = 'burn';
    await S.press('KeyE');
    await S.run(1);
    r.kind = hearth.kind;
    r.healed = lead.hp === S.maxHp(lead) && !lead.status;
    if (!r.healed) S.issue('resting at the ' + hearth.kind + ' left the lead on ' + lead.hp + '/' + S.maxHp(lead) + ' status ' + lead.status);
    g.save();
    r.saveBytes = Object.keys(window.localStorage).map((k) => (window.localStorage.getItem(k) || '').length).reduce((a, b) => a + b, 0);
    if (r.saveBytes < 100) S.issue('no save written to localStorage');
    const stone = g.restSpots.find((s) => s.kind === 'waystone' && s.id !== 'emberwick');
    S.go(stone.x + 1.5, stone.z + 1.5, stone.x, stone.z);
    await S.run(2);
    r.attuned = Object.keys(g.flags.waystones || {});
    if (!(g.flags.waystones || {})[stone.id]) S.issue('standing at ' + stone.id + ' did not attune it');
    const from = { x: g.player.position.x, z: g.player.position.z };
    const travel = g.travelFrom(stone);
    await S.run(1);
    await S.press('Enter');
    await S.run(2);
    r.travelledTo = await travel;
    r.movedMetres = Math.round(Math.hypot(g.player.position.x - from.x, g.player.position.z - from.z));
    if (!r.travelledTo) S.issue('confirming on the travel screen travelled nowhere');
    else if (r.movedMetres < 5) S.issue('travel to ' + r.travelledTo + ' moved the apprentice ' + r.movedMetres + ' m');
    return { ...r, ...state() };`, 900000);

  // --- 7. all three errands -----------------------------------------------------------------------
  out.phases.errands = await ev(`
    const r = { lines: {}, cards: [g.inventory.sealCards] };
    const state = () => ({ ...(g.flags.errands || {}) });
    // Offered by talking; Tobin's is met by meeting a Rillfin, Marra's by sealing a Glowcap,
    // Ysolde's by carrying her crate back.
    r.lines.miller = await S.talkTo('miller');
    r.lines.innkeeper = await S.talkTo('innkeeper');
    // Spending your last card used to be a dead end: nothing but errand rewards grants one, and
    // one of those rewards needs a seal. Empty the purse and check the trader covers it.
    g.inventory.sealCards = 0;
    r.lines.trader = await S.talkTo('trader');
    r.spared = g.inventory.sealCards;
    if (!r.spared) S.issue('with no Seal Cards left, talking to the trader granted none - nothing can be sealed again');
    // The two spare cards prove the dead end is gone, but a Glowcap (catch rate 60) needs more
    // throws than that; a player arrives with the other errands' rewards in hand, so stand in.
    g.inventory.sealCards += 6;
    r.offered = state();
    if (Object.values(r.offered).filter((s) => s === 'active').length < 3) S.issue('talking to all three villagers left ' + JSON.stringify(r.offered));
    await S.fight('rillfin', Math.max(2, S.lead().level - 6), {});
    r.sawRillfin = g.seen.has('rillfin');
    if (!r.sawRillfin) S.issue('fighting a Rillfin did not mark it seen');
    S.night(true);
    await S.grind(8, () => g.caught.has('glowcap'), () => 'glowcap', { seal: true, cap: 99, under: 0, night: true });
    S.night(false);
    r.sealedGlowcap = g.caught.has('glowcap');
    r.cardsLeft = g.inventory.sealCards;
    if (!r.sealedGlowcap) S.issue('8 attempts did not seal a Glowcap (' + r.cardsLeft + ' cards left)');
    const crate = { x: 73, z: -53 };
    S.go(crate.x + 1, crate.z + 1, crate.x, crate.z);
    await S.run(1.5);
    r.cratePrompt = !!g.errands.near(g.player.position);
    if (!r.cratePrompt) S.issue('no pickup prompt standing 1.4 m from the ink crate');
    await S.press('KeyE');
    await S.run(0.5);
    r.carrying = state().ysolde === 'carrying' || Object.values(state()).includes('carrying');
    if (!r.carrying) S.issue('pressing E at the crate did not pick it up: ' + JSON.stringify(state()));
    r.crateHidden = !g.errands.crate.visible;
    if (!r.crateHidden) S.issue('the ink crate is still in the world after being picked up');
    // Measure the reward across the return conversations alone: the seal attempts earlier in this
    // phase spend cards too, so the purse can end lower than it started and still have been paid.
    const beforeReturn = g.inventory.sealCards;
    r.lines.back = { miller: await S.talkTo('miller'), innkeeper: await S.talkTo('innkeeper'), trader: await S.talkTo('trader') };
    r.reward = g.inventory.sealCards - beforeReturn;
    r.done = state();
    r.cards.push(g.inventory.sealCards);
    const finished = Object.values(r.done).filter((s) => s === 'done').length;
    if (finished < 3) S.issue('only ' + finished + ' of 3 errands completed: ' + JSON.stringify(r.done));
    if (r.reward <= 0) S.issue('handing in the errands paid no Seal Cards (' + r.reward + ')');
    r.repeat = await S.talkTo('miller');
    if (!r.repeat) S.issue('a finished errand giver would not talk again');
    return { ...r, ...state() };`, 2400000);

  // --- 8. the road and the Guardian ---------------------------------------------------------------
  out.phases.road = await ev(`
    const r = { gates: {} };
    for (const gate of g.gates.list) {
      if (gate.id === 'gustbridge') continue;
      const at = gate.at;
      S.go(at.x + 4, at.z + 1, at.x, at.z);
      await S.run(0.5);
      const prompt = g.gates.near(g.player.position);
      await S.press('KeyE');
      const open = await S.run(8, () => g.gates.isOpen(gate.id));
      r.gates[gate.id] = { open, type: gate.type, can: !!prompt?.can, by: prompt?.who && g.roster.species(prompt.who.speciesId).name, prompt: prompt?.text };
      if (!open) S.issue('the ' + gate.id + ' gate (' + gate.type + ') did not open: ' + JSON.stringify(r.gates[gate.id]));
    }
    r.boulders = r.gates.boulders?.open;
    const e = g.gates.ends[0];
    S.go(e.x, e.z + 1, e.x, e.z - 10);
    await S.run(0.5);
    await S.press('KeyE');
    r.bridge = await S.run(8, () => g.gates.isOpen('gustbridge'));
    if (!r.bridge) S.issue('the Gust Bridge did not open');
    const z0 = g.player.position.z;
    await S.press('KeyE');
    await S.run(10, () => !g.gates.riding && Math.abs(g.player.position.z - z0) > 5);
    r.crossed = Math.round(g.player.position.z - z0);
    if (Math.abs(r.crossed) < 5) S.issue('riding the bridge moved the apprentice ' + r.crossed + ' m');
    return { ...r, ...state() };`, 900000);
  await page.shot(`${OUT}/play-${EGG}${BRANCH}-road.png`, CLIP);

  out.phases.guardian = await ev(`
    const b = g.battle;
    b.autoGrade = 'resonant';
    b.autoChoose = (o) => (o.surge && o.surge.ready
      ? { kind: 'surge' }
      : { kind: 'move', moveId: S.best(o).id });
    for (let tries = 0; tries < 3 && !g.flags.guardianCalmed; tries += 1) {
      b.outcome = null;
      const c = g.guardian.centre;
      S.go(c.x - 8, c.z + 9, c.x, c.z);
      await S.run(0.5);
      await S.press('KeyE');
      await S.run(400, () => g.modes.name === 'explore' && g.battle.outcome);
      S.log.push('vaelgrim:' + b.outcome?.result + ' turns ' + b.battle.turns);
      if (!g.flags.guardianCalmed) g.rest();
    }
    if (!g.flags.guardianCalmed) S.issue('the Guardian was not calmed in 3 attempts');
    return { calmed: !!g.flags.guardianCalmed, tries: S.log.filter((l) => l.startsWith('vaelgrim')).length, flags: Object.keys(g.flags) };`, 1800000);
  await page.shot(`${OUT}/play-${EGG}${BRANCH}-guardian.png`, CLIP);

  out.simMinutes = await page.eval('+((window.wildbond.loop.time - window.__play.t0) / 60).toFixed(1)');
  out.fights = await page.eval('window.__play.fights');
  out.issues = await page.eval('window.__play.issues');
  out.log = await page.eval('window.__play.log');
  out.consoleErrors = page.console.filter((l) => /error|unhandled|uncaught/i.test(l)).slice(0, 8);
  return out;
}
