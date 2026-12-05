// Boot: renderer, valley, physics, sky, then the loop. Each step reports to the boot screen
// so a slow or failing step is visible instead of a black page.
import * as THREE from 'three/webgpu';
// First: the graphics tier rewrites render/vegetation settings before anything is built from them.
import { tier as quality, chosen as qualityChosen, bench, pickTier } from './render/quality.js';
import hearthvale from '../data/hearthvale.json';
import renderCfg from '../data/render.json';
import { createRenderer } from './render/renderer.js';
import { buildHeightfield } from './world/heightfield.js';
import { buildSurfaces } from './art/surfaces.js';
import { buildTerrain, terrainDetail } from './world/terrain.js';
import { Sky } from './world/sky.js';
import { createPhysics } from './physics/physics.js';
import { Input } from './core/input.js';
import { Loop } from './core/loop.js';
import { Modes } from './core/modes.js';
import { Debug } from './core/debug.js';
import { FlyCam } from './core/flycam.js';
import { buildFieldTextures } from './world/fieldTextures.js';
import { buildForest } from './world/forest.js';
import { buildGrass } from './world/grass.js';
import { createTrample } from './world/trample.js';
import { buildLife } from './world/life.js';
import { buildLandmarks } from './world/landmarks.js';
import { Weather } from './world/weather.js';
import { Soundscape } from './audio/soundscape.js';
import { polylineDistance } from './world/heightfield.js';
import { Screens, saveSettings } from './ui/screens.js';
import { Gates } from './world/gates.js';
import { Guardian } from './world/guardian.js';
import { Errands } from './world/errands.js';
import { buildRiver } from './world/river.js';
import { Player } from './actors/player.js';
import { buildVillage } from './world/village.js';
import { buildWayside } from './world/scatter.js';
import { placed } from './world/placed.js';
import { MainQuest } from './world/quest.js';
import { Lineup } from './actors/lineup.js';
import { WildSpawner } from './actors/wild.js';
import { Companion } from './actors/companion.js';
import { Villagers, Dialogue } from './actors/npc.js';
import npcCfg from '../data/npcs.json';
import { Sfx } from './audio/sfx.js';
import { BattleMode } from './battle/controller.js';
import { LiveMode } from './battle/liveMode.js';
import liveCfg from '../data/live.json';
import { roster, progression, stage } from './battle/data.js';
import { readSave, writeSave, clearSave, slotStatus } from './game/save.js';
import { smoothClock } from './actors/smooth.js';
import { Prologue } from './ui/prologue.js';
import { Journal } from './ui/journal.js';
import { fill } from './ui/icons.js';
import story from '../data/story.json';
import emberwick from '../data/emberwick.json';
import landmarkCfg from '../data/landmarks.json';

const bootEl = document.getElementById('boot');
const statusEl = document.getElementById('boot-status');
const timings = {};

/** Resolves after the game loop has drawn `n` more frames. */
const drawnFrames = (n) => new Promise((resolve) => {
  let left = n;
  const tick = () => { left -= 1; if (left <= 0) resolve(); else requestAnimationFrame(tick); };
  requestAnimationFrame(() => requestAnimationFrame(tick));
});

/** Lets the boot screen repaint between heavy synchronous steps. */
const nextFrame = () => new Promise((resolve) => setTimeout(resolve, 0));

async function step(label, key, fn) {
  statusEl.textContent = label;
  await nextFrame();
  const t0 = performance.now();
  const result = await fn();
  timings[key] = Math.round(performance.now() - t0);
  return result;
}

const dev = renderCfg.devKeys || new URLSearchParams(window.location.search).has('dev');

async function boot() {
  const bootStart = performance.now();
  // The heightfield grids and ground surface bytes (~1.4 s of CPU) are generated in a worker while
  // the main thread creates the renderer and parses the creature models (which need it).
  const worker = new Worker(new URL('./world/genWorker.js', import.meta.url), { type: 'module' });
  const generated = new Promise((resolve, reject) => {
    worker.onmessage = ({ data }) => { worker.terminate(); resolve(data); };
    worker.onerror = (e) => reject(new Error(`generation worker: ${e.message}`));
  });
  worker.postMessage(hearthvale);
  const gfx = await step('Preparing the renderer', 'renderer', () => createRenderer(document.getElementById('view')));
  await step('Waking the creatures', 'models', async () => (await import('./art/creatures.js')).preloadModels(gfx.renderer));
  const { grids, surfaces: bytes } = await step('Shaping Hearthvale', 'generate', () => generated);
  const field = await step('Shaping Hearthvale', 'heightfield', () => buildHeightfield(hearthvale, grids));
  const surfaces = await step('Painting the ground', 'surfaces', () => buildSurfaces(bytes));
  await step('Laying the valley floor', 'terrain', () => buildTerrain(field, surfaces, gfx.scene));
  const physics = await step('Settling the earth', 'physics', async () => {
    const p = await createPhysics();
    p.addTerrain(field, hearthvale.physicsSegments);
    return p;
  });
  const village = await step('Building Emberwick', 'village', () => buildVillage(field, gfx.scene, physics));
  const fieldTex = await step('Reading the land', 'fieldTextures', () => buildFieldTextures(field, village.footprints));
  const forest = await step('Growing the forests', 'forest', () => buildForest(field, gfx.scene, physics));
  const landmarks = await step('Raising the old stones', 'landmarks', () => buildLandmarks(field, gfx.scene, physics, village.material));
  const wayside = await step('Signing the roads', 'wayside', () => buildWayside(field, gfx.scene, physics, village.material));
  const life = await step('Waking the valley', 'life', () => buildLife(field, village, gfx.scene));
  const trample = createTrample();
  const grass = await step('Sowing the meadows', 'grass', () => buildGrass(fieldTex, gfx.scene, trample));
  const river = await step('Filling Silverrun', 'river', () => buildRiver(field, gfx.scene, fieldTex));
  const sky = await step('Raising the sky', 'sky', () => new Sky(gfx));
  const weather = new Weather(gfx.scene);
  sky.weather = weather;

  const input = new Input(gfx.renderer.domElement);
  const fly = new FlyCam(gfx.camera, input, field);
  fly.frameZone({ centre: [30, 60], radius: [150, 150] }, 1.05, 0.28);
  const player = await step('Waking the apprentice', 'player', () => new Player({
    scene: gfx.scene, physics, input, field, camera: gfx.camera, spawn: hearthvale.spawn,
  }));

  // A save restores everything; without one, the prologue's egg choice starts the party.
  const save = readSave();
  const known = (m) => Boolean(roster.table[m.speciesId] && roster.designs[m.speciesId]);
  const party = save ? save.party.filter(known).map((m) => roster.normalize(m)) : [];
  const storage = save ? save.storage.filter(known).map((m) => roster.normalize(m)) : [];
  if (save) {
    const { x, z, facing } = save.player;
    player.placeAt(new THREE.Vector3(x, field.heightAt(x, z), z), facing);
    sky.hour = save.hour;
  }
  const lineup = new Lineup({ scene: gfx.scene, field, fly, ui: document.getElementById('ui') });
  const companion = new Companion({ scene: gfx.scene, field, player, physics, speciesId: party[0]?.speciesId ?? null });
  const wild = new WildSpawner({ scene: gfx.scene, field, sky, physics });
  // UPGRADE-PLAN step 4 prototype: Recast paths for wild creatures and the companion, only with ?nav
  // (loaded on demand, so the default game never fetches the recast wasm). Built in a worker while
  // the boot carries on; until it arrives everything steers straight, as without it.
  if (new URLSearchParams(location.search).has('nav')) {
    const navStart = performance.now();
    import('./world/nav.js').then((m) => m.buildNav(field, physics)).then((nav) => {
      if (!nav) return;
      timings.nav = Math.round(performance.now() - navStart);
      companion.nav = nav;
      wild.nav = nav;
      for (const c of wild.creatures) c.nav = nav;
      game.nav = nav;
    });
  }
  const sfx = new Sfx();
  const sound = new Soundscape(sfx);
  // A wild creature that notices the apprentice calls out, louder the closer it is.
  wild.onCall = (c) => { if (c.position.distanceTo(player.position) < 25) sound.call(Math.max(0.5, c.built.height ?? 1), 'cry'); };
  const modes = new Modes();

  const game = {
    gfx, field, physics, sky, input, fly, timings, THREE, terrainDetail, forest, grass, trample, wayside, life, landmarks, sound, river, player, village, lineup, companion, wild, nav: null,
    sfx, modes, roster, party, storage, spawn: hearthvale.spawn, flying: false, quality, placed,
    inventory: save?.inventory ?? { sealCards: progression.startingSealCards },
    seen: new Set(save?.seen ?? []), caught: new Set(save?.caught ?? []), flags: save?.flags ?? {},
    playSeconds: save?.playSeconds ?? 0,   // time in the valley (free play), shown in the slot list
  };
  const battle = new BattleMode(game);
  game.battle = battle;
  player.vfx = battle.vfx;   // splashes and ripples while wading (POLISH2 item 7)
  // A landing plays a footstep on the ground he lands on (Player.land).
  player.onLand = () => {
    if (!sound.ready) return;
    const sp = field.splatAt(player.position.x, player.position.z);
    const surface = Object.entries(sp).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'grass';
    sound.step(sfx.ctx.currentTime, surface);
  };

  const ui = document.getElementById('ui');
  const prologue = new Prologue(ui, sfx);
  const journal = new Journal(ui, game);
  journal.onChange = () => game.save();
  game.prologue = prologue;
  game.journal = journal;
  const notice = document.createElement('div');
  notice.className = 'notice';
  notice.hidden = true;
  ui.appendChild(notice);
  let noticeTimer = 0;
  let noticeHeld = false;
  game.notify = (text, seconds = 4) => {
    notice.textContent = text;
    notice.hidden = false;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { notice.hidden = true; }, seconds * 1000);
  };
  // Battles read the weather's dominant state (winsRain -> Scaldrin).
  Object.defineProperty(game, 'weather', { get: () => weather.state, enumerable: true });
  game.weatherSystem = weather;
  // A failed write (storage full or blocked) is told to the player, never silent (save-systems playbook).
  game.save = () => { const ok = writeSave(game); if (!ok) game.notify(story.screens.saveFailed, 6); return ok; };

  // Resting: the Emberwick hearth and waystones heal the whole party and save.
  const restSpots = [
    ...emberwick.props.filter((p) => emberwick.rest.kinds.includes(p.kind))
      .map((p) => ({ kind: p.kind, x: p.at[0], z: p.at[1], ...(p.kind === 'waystone' ? { id: 'emberwick', name: story.waystones.emberwick } : {}) })),
    ...landmarkCfg.waystones.list.map((w) => ({ kind: 'waystone', id: w.id, name: w.name, x: w.at[0], z: w.at[1] })),
  ];
  const waystones = restSpots.filter((s) => s.kind === 'waystone');
  const attuned = () => (game.flags.waystones ??= { emberwick: true });
  const prompt = document.createElement('div');
  prompt.className = 'prompt';
  prompt.hidden = true;
  ui.appendChild(prompt);
  let restNear = null;
  let talkNear = null;
  const villagers = new Villagers({ scene: gfx.scene, field, physics });
  const dialogue = new Dialogue(ui, game);
  game.villagers = villagers;
  game.dialogue = dialogue;
  game.restSpots = restSpots;
  game.hasSave = !!save;
  game.renderCfg = renderCfg;
  const screens = new Screens(ui, game);
  game.screens = screens;
  const gates = new Gates(game);
  game.gates = gates;
  gates.applySaved();
  let gateNear = null;
  const guardian = new Guardian(game, ui);
  game.guardian = guardian;
  let guardNear = null;
  const errands = new Errands(game, ui);
  game.errands = errands;
  const quest = new MainQuest(game);
  game.quest = quest;
  let crateNear = null;
  const restSpotNear = (pos) => restSpots.find((s) => Math.hypot(pos.x - s.x, pos.z - s.z) < emberwick.rest.radius) || null;
  game.rest = () => {
    const tired = party.some((m) => m.hp < roster.stats(m).hp || m.status);
    for (const m of party) roster.heal(m);
    game.save();
    game.notify(tired ? story.rest.done : story.rest.already, 4);
    sfx.play('level');
    battle.vfx.burst(player.position.clone().add(new THREE.Vector3(0, 1, 0)), 'heal', emberwick.rest.burst);
    return tired;
  };
  game.newGame = () => { clearSave(); window.location.reload(); };

  /** Resting at a waystone offers every other attuned one; the apprentice steps out beside it. */
  game.travelFrom = async (from) => {
    const places = waystones.filter((w) => w !== from && attuned()[w.id]);
    if (!places.length) return null;
    const id = await screens.travel(fill(story.waystones.heading, { name: from.name }), places);
    const to = waystones.find((w) => w.id === id);
    if (!to) return null;
    // Step out 2.5 m from the stone, on the side facing the valley's centre, facing the stone.
    const away = new THREE.Vector3(-to.x, 0, -to.z).normalize();
    const at = new THREE.Vector3(to.x + away.x * 2.5, 0, to.z + away.z * 2.5);
    at.y = field.heightAt(at.x, at.z);
    player.placeAt(at, Math.atan2(to.x - at.x, to.z - at.z));
    player.cam.yaw = player.facing + Math.PI;
    player.cam.initialised = false;
    battle.vfx.burst(at.clone().add(new THREE.Vector3(0, 1, 0)), 'seal', emberwick.rest.burst);
    sfx.play('whoosh');
    game.notify(fill(story.waystones.arrived, { name: to.name }), 4);
    game.save();
    return to.id;
  };

  /** The chosen egg hatches beside the apprentice, and the valley opens up. */
  const hatch = (speciesId) => {
    party.push(roster.create(speciesId, progression.starterLevel));
    game.caught.add(speciesId);
    companion.setSpecies(speciesId);
    const at = companion.built.group.position.clone().add(new THREE.Vector3(0, 0.4, 0));
    battle.vfx.burst(at, 'seal', stage.particles.counts.seal);
    battle.vfx.flashAt(at, '#fff4d0', stage.flash.hatchScale);
    sfx.play('sealed');
    game.notify(fill(story.prologue.hatched, { name: roster.species(speciesId).name }), 7);
    game.flags.prologueDone = true;
    wild.enabled = true;
    player.frozen = false;
    input.pointerLock = true;
    game.save();
  };
  let sinceSave = 0;
  let titleAngle = 0.6;

  modes.register('explore', {
    update(dt) {
      battle.vfx.update(dt, dt);
      restNear = null;
      if (screens.handleInput(input)) {
        // The title drifts the camera slowly round the valley; other screens freeze play.
        if (screens.mode === 'title') {
          titleAngle += dt * 0.03;
          const c = new THREE.Vector3(20, 0, 60);
          fly.lookFrom(new THREE.Vector3(c.x + Math.sin(titleAngle) * 170, 70, c.z + Math.cos(titleAngle) * 170), c.clone().setY(8));
        }
        return;
      }
      if (guardian.update(dt)) { guardNear = null; return; }
      if (prologue.active) {
        prologue.handleInput(input);
        player.update(dt);
        return;
      }
      if (dialogue.active) {
        if (dialogue.handleInput(input)) player.frozen = false;
        player.update(dt);
        companion.update(dt);
        villagers.update(dt, player.position, gfx.camera.position);
        return;
      }
      if (journal.active) {
        journal.handleInput(input);
        player.update(dt);
        companion.update(dt);
        return;
      }
      if (input.pressed('journal') && party.length && !game.flying && !lineup.active) {
        journal.open();
        return;
      }
      if (input.pressed('menu')) { screens.pause(); return; }
      if (input.pressed('map')) { screens.openMap(); return; }
      if (!game.flying) screens.update(dt, field.zoneAt(player.position.x, player.position.z));
      sinceSave += dt;
      game.playSeconds += dt;
      if (party.length && sinceSave >= progression.autosaveSeconds) {
        sinceSave = 0;
        game.save();
      }
      villagers.update(dt, player.position, gfx.camera.position);
      restNear = party.length && !game.flying && !lineup.active ? restSpotNear(player.position) : null;
      talkNear = !restNear && !game.flying && !lineup.active ? villagers.near(player.position) : null;
      gateNear = !restNear && !talkNear && !game.flying && !gates.anim && !gates.riding ? gates.near(player.position) : null;
      guardNear = party.length && !restNear && !talkNear && !gateNear && !game.flying && !lineup.active ? guardian.near(player.position) : null;
      crateNear = !restNear && !talkNear && !gateNear && !guardNear && !game.flying ? errands.near(player.position) : null;
      gates.update(dt);
      if (crateNear && input.pressed('interact')) {
        errands.pick();
      } else if (guardNear && input.pressed('interact')) {
        guardNear = null;
        guardian.begin();
        return;
      } else if (gateNear && gateNear.can && input.pressed('interact')) {
        gates.use(gateNear);
      } else if (talkNear && input.pressed('interact')) {
        player.frozen = true;
        dialogue.open(talkNear.spec.name, errands.talk({ ...talkNear.spec, lines: villagers.linesFor(talkNear.spec, game) }), npcCfg.hint, talkNear);
      } else if (restNear && input.pressed('interact')) {
        sinceSave = 0;
        game.rest();
        if (restNear.kind === 'waystone') game.travelFrom(restNear);
      }
      // Walking up to a waystone attunes it for travel.
      if (party.length && !game.flying) {
        for (const w of waystones) {
          if (attuned()[w.id] || Math.hypot(player.position.x - w.x, player.position.z - w.z) > landmarkCfg.waystones.attuneRadius) continue;
          attuned()[w.id] = true;
          game.notify(fill(story.waystones.attuned, { name: w.name }), 5);
          sfx.play('bondFull');
          game.save();
        }
      }
      if (dev && input.pressed('flycam')) {
        game.flying = !game.flying;
        if (game.flying) fly.lookFrom(gfx.camera.position.clone(), player.position.clone().add(new THREE.Vector3(0, 1.5, 0)));
      }
      if (dev && input.pressed('lineup')) game.flying = lineup.toggle();
      if (game.flying) fly.update(dt);
      else player.update(dt);
      if (!lineup.active) {
        companion.update(dt);
        wild.update(dt, player);
      }
    },
    render(alpha, frameDt) {
      if (!game.flying) player.render(alpha, frameDt, sky.isNight);
      companion.render(alpha);
      wild.render(alpha);
      lineup.update(frameDt, gfx.camera);
      const text = restNear ? fill(story.rest.prompt, { place: story.rest.places[restNear.kind] })
        : talkNear ? fill(npcCfg.prompt, { name: talkNear.spec.name })
        : gateNear ? gateNear.text
        : guardNear ? guardNear.text
        : crateNear ? crateNear.text : '';
      if (prompt.textContent !== text) prompt.textContent = text;
      prompt.hidden = !text || dialogue.active || modes.name !== 'explore';
      if (!game.atTitle) quest.update(player.position);
      // The egg screen (until its fade-out ends), the journal and a dialogue close-up own the view.
      errands.setCovered(!prologue.el.hidden || journal.active || dialogue.active);
      // A notice raised as a dialogue opens would sit on the letterbox bar: it waits for the end.
      if (dialogue.active && !notice.hidden) { clearTimeout(noticeTimer); notice.hidden = true; noticeHeld = true; }
      else if (!dialogue.active && noticeHeld) { noticeHeld = false; game.notify(notice.textContent); }
      errands.updateMarks(!dialogue.active && !journal.active && !game.flying && !lineup.active && !game.atTitle && party.length > 0);
    },
    exit() { prompt.hidden = true; errands.updateMarks(false); },
  });
  // Pause in a fight (UPGRADE-PLAN P1): while the pause screens are up, the fight's update is not
  // called at all, so its clock, waits, hit-stop and vfx all stand still. A turn battle pauses only
  // between timing rings (a ring is timed on the wall clock); Esc during a ring opens the menu as the
  // ring ends. In the party picker Esc means Back, not pause.
  let pauseWanted = false;
  modes.register('battle', {
    enter: (payload) => { pauseWanted = false; return battle.enter(payload); },
    exit: () => { pauseWanted = false; battle.exit(); },
    update(dt) {
      if (screens.handleInput(input)) return;
      if (input.pressed('menu') && !battle.ui.partyResolve) pauseWanted = true;
      if (pauseWanted && !battle.ring && !battle.ui.partyResolve) { pauseWanted = false; screens.pause(); return; }
      player.update(dt);
      battle.update(dt);
    },
    render(alpha, frameDt) {
      player.render(alpha, frameDt, sky.isNight);
      battle.render(frameDt);
    },
  });

  // Touching a wild creature starts a battle right where you stand.
  wild.onEngage((event) => {
    if (modes.name !== 'explore' || game.flying || lineup.active || journal.active || !party.length) return;
    modes.set(liveTrial ? 'live' : 'battle', event);
  });
  modes.onChange((name, previous) => {
    if (name === 'battle' || name === 'live') { screens.hideBanner(); errands.setCovered(true); }
    // The live trial writes nothing to the save: it only gives the tracker back.
    if (previous === 'live') { errands.setCovered(false); errands.refresh(); }
    if (previous !== 'battle') return;
    game.save();
    errands.refresh();
    guardian.afterBattle();
  });
  // Not from the title or slot screens: the loaded game may not be the slot being opened or deleted there.
  // Nor mid-fight (save-systems playbook: save at safe boundaries): the last save before the fight stands.
  window.addEventListener('pagehide', () => { if (party.length && !game.atTitle && modes.name !== 'battle' && modes.name !== 'live') writeSave(game); });

  /** Starts a battle with a creature placed just ahead of the apprentice (checks and debugging). */
  game.debugBattle = (speciesId, level = 4, opening = null) => {
    const f = player.facing;
    const at = player.position.clone().add(new THREE.Vector3(Math.sin(f), 0, Math.cos(f)).multiplyScalar(2.4));
    const creature = wild.spawnAt(speciesId, level, at);
    creature.engaged = true;
    return modes.set('battle', { creature, ambush: opening === 'ambush', charged: opening === 'charged' });
  };
  // The real-time command fight TRIAL (docs/BATTLE-SYSTEM-RESEARCH.md): only with ?live, where a
  // touched wild creature starts a live fight instead of a turn-based battle, and B spawns one ahead.
  const liveTrial = new URLSearchParams(location.search).has('live');
  const live = new LiveMode(game);
  game.live = live;
  modes.register('live', {
    enter: (payload) => live.enter(payload),
    exit: () => live.exit(),
    update(dt) {
      // The live fight pauses at once: its clock is the fight's own (live.js), and press times are
      // read on it only for presses made after the pause closes.
      if (screens.handleInput(input)) return;
      if (input.pressed('menu')) { screens.pause(); return; }
      live.update(dt);
    },
    render(alpha, frameDt) { player.render(alpha, frameDt, sky.isNight); },
  });
  // B cycles live.json spawnCycle (one foe per archetype); a check passes species + temperament itself.
  let spawnNext = 0;
  game.debugLive = (speciesId, temperament) => {
    if (!speciesId) { const c = liveCfg.spawnCycle[spawnNext++ % liveCfg.spawnCycle.length]; speciesId = c.species; temperament = c.temperament; }
    const f = player.facing;
    const at = player.position.clone().add(new THREE.Vector3(Math.sin(f), 0, Math.cos(f)).multiplyScalar(liveCfg.spawnAhead));
    const creature = wild.spawnAt(speciesId, liveCfg.foeLevel, at, temperament ?? 'docile');
    creature.engaged = true;
    return modes.set('live', { creature });
  };
  if (liveTrial) window.addEventListener('keydown', (e) => { if (e.code === liveCfg.spawnKey && modes.name === 'explore' && party.length && !game.atTitle) game.debugLive(); });

  const loop = new Loop({
    update(dt) {
      smoothClock.step += 1;   // which sim step actors' render interpolation belongs to (smooth.js)
      input.pollGamepad();
      if (input.pressed('debug')) debug.toggle();
      modes.update(dt);
      // The day clock and the weather stand still while a menu, the map, the title or the journal is
      // up (playbook game-ui-ux: pause freezes the world; night must not fall behind a menu).
      const held = screens.mode !== null || journal.active;
      if (!held) {
        sky.advance(dt);
        weather.update(dt, field.zoneAt(player.position.x, player.position.z)?.id ?? null);
      }
      village.update(dt, sky.isNight);
      physics.step(dt);
      player.afterStep();
      input.endFrame();
    },
    render(alpha, frameDt) {
      modes.render(alpha, frameDt);
      sky.update(game.flying ? gfx.camera.position : player.position);
      life.update(sky.sunDir.y);
      grass.update(gfx.camera.position, sky.sunDir, gfx.camera.getWorldDirection(new THREE.Vector3()));
      if (modes.name === 'explore') {
        if (!game.flying) trample.stamp(player.position.x, player.position.z, trample.radius.apprentice, frameDt);
        const cp = companion.built && companion.built.group.visible ? companion.built.group.position : null;
        if (cp) trample.stamp(cp.x, cp.z, trample.radius.creature, frameDt);
        for (const c of wild.creatures) if (c.group) trample.stamp(c.group.position.x, c.group.position.z, trample.radius.creature, frameDt);
      }
      trample.update(frameDt);
      // The soundscape follows the listener: the camera in fly mode, else the apprentice.
      const ear = game.flying ? gfx.camera.position : player.position;
      const sp = field.splatAt(ear.x, ear.z);
      let surface = 'grass';
      let most = 0;
      for (const [k, v] of Object.entries(sp)) if (v > most) { most = v; surface = k; }
      sound.update(frameDt, {
        battle: modes.name === 'battle', night: sky.isNight, rain: weather.mix.rain,
        riverDistance: polylineDistance(ear.x, ear.z, field.cfg.river.points).d - field.cfg.river.halfWidth,
        walking: !game.flying && player.body?.grounded !== false && modes.name === 'explore',
        speed: Math.hypot(player.velocity.x, player.velocity.z), surface,
      });
      const gp = game.flying ? gfx.camera.position : player.position;
      gfx.grade.update(frameDt, field.zoneAt(gp.x, gp.z)?.id ?? null, weather.mix.saturation);
      gfx.render();
      debug.frame();
    },
  });
  const debug = new Debug(document.getElementById('debug'), gfx, loop);
  debug.setExtra(() => {
    const p = gfx.camera.position;
    const zone = field.zoneAt(p.x, p.z);
    return [
      `pos ${p.x.toFixed(0)}, ${p.y.toFixed(0)}, ${p.z.toFixed(0)}  ground ${field.heightAt(p.x, p.z).toFixed(1)}`,
      `zone ${zone ? `${zone.name} ${zone.levels ? 'Lv ' + zone.levels.join('–') : ''}` : 'wilds'}  mode ${modes.name}`,
      `time ${sky.clock()}  sun ${sky.elevation.toFixed(0)}°`,
      `trees ${forest.placements.length}  blades ${(grass.blades / 1000).toFixed(0)}k`,
      `wild ${wild.creatures.length}: ${wild.creatures.slice(0, 4).map((c) => `${c.speciesId[0]}:${c.state}`).join(' ')}`,
      `player ${player.anim.state}  ${Math.hypot(player.velocity.x, player.velocity.z).toFixed(1)} m/s  ${player.body.grounded ? 'grounded' : 'air'}${player.crouching ? '  crouched' : ''}${game.flying ? '  [fly cam]' : ''}`,
    ];
  });
  debug.toggle(renderCfg.debugDefault || dev);

  // Synchronous timing: requestAnimationFrame never fires in a hidden tab, so scripted
  // checks render frames directly and read CPU time, then resolve GPU time.
  // Whole-frame timing. The render pipeline's final full-screen pass resets renderer.info, so
  // counters are accumulated manually across every pass; and waiting for the GPU queue to
  // drain measures what the GPU actually spent, which works even in a hidden tab.
  game.bench = async (frames = 60) => {
    const device = gfx.renderer.backend.device;
    const info = gfx.renderer.info;
    const samples = [];
    let draws = 0;
    let tris = 0;
    info.autoReset = false;
    try {
      for (let i = 0; i < frames; i += 1) {
        info.reset();
        const t0 = performance.now();
        if (!game.flying) player.render(1, 1 / 60, sky.isNight);
        sky.update(game.flying ? gfx.camera.position : player.position);
        grass.update(gfx.camera.position, sky.sunDir, gfx.camera.getWorldDirection(new THREE.Vector3()));
        gfx.render();
        if (device) await device.queue.onSubmittedWorkDone();
        samples.push(performance.now() - t0);
        draws = info.render.drawCalls;
        tris = info.render.triangles;
      }
    } finally {
      info.autoReset = true;
    }
    samples.sort((a, b) => a - b);
    return {
      backend: gfx.backend,
      frameMedianMs: +samples[Math.floor(frames / 2)].toFixed(2),
      frameP95Ms: +samples[Math.floor(frames * 0.95)].toFixed(2),
      drawCalls: draws,
      triangles: tris,
    };
  };
  game.loop = loop;
  game.debug = debug;
  game.smoothClock = smoothClock;
  window.wildbond = game;

  // The GPU device was lost (renderer.js): save if it is a safe moment, stop the loop and say so,
  // with a reload, instead of a frozen black screen (playbook performance-optimization: fail loudly).
  window.addEventListener('wildbond:gpulost', () => {
    const saved = party.length && !game.atTitle && modes.name === 'explore' && game.save();
    loop.stop();
    const el = document.getElementById('boot') ?? Object.assign(document.createElement('div'), { id: 'boot' });
    el.classList.remove('gone');
    el.replaceChildren();
    const box = document.createElement('div');
    const h = Object.assign(document.createElement('h1'), { textContent: 'WILDBOND' });
    const p = Object.assign(document.createElement('p'), { textContent: saved ? story.screens.gpuLostSaved : story.screens.gpuLost });
    const b = Object.assign(document.createElement('button'), { className: 'gpu-reload', textContent: story.screens.gpuReload });
    b.addEventListener('click', () => window.location.reload());
    box.append(h, p, b);
    el.append(box);
    document.body.append(el);
    game.gpuLost = true;
  }, { once: true });

  await modes.set('explore');
  sky.update(gfx.camera.position);
  // Every creature's shaders compile behind the loading screen, next to the apprentice so the
  // shadow pass compiles too. Compiling on a creature's first appearance stalled 170 ms per species
  // (3.9 s on a cold browser shader cache), which read as the game freezing every few seconds.
  const warm = async () => {
    // Concept blockouts (dev only) appear only in the lineup, so they are not warmed: 55 -> 34 species.
    const { takeCreature, releaseCreature, PLAYABLE_IDS: SPECIES_IDS } = await import('./art/creatures.js');
    let buildMs = 0;
    let drawMs = 0;
    const cam = gfx.camera;
    const saved = { pos: cam.position.clone(), quat: cam.quaternion.clone() };
    const focus = player.position.clone();
    // Fly-cam mode stops the follow camera moving the view while the warm-up draws.
    const wasFlying = game.flying;
    game.flying = true;
    fly.lookFrom(focus.clone().add(new THREE.Vector3(0, renderCfg.warm.cameraUp, renderCfg.warm.cameraBack)), focus);
    sky.update(focus);
    for (let k = 0; k < SPECIES_IDS.length; k += renderCfg.warm.batch) {
      statusEl.textContent = `${renderCfg.warm.label} ${Math.min(SPECIES_IDS.length, k + renderCfg.warm.batch)} / ${SPECIES_IDS.length}`;
      await nextFrame();
      const tb = performance.now();
      const built = SPECIES_IDS.slice(k, k + renderCfg.warm.batch).map((id, n) => {
        const c = takeCreature(id);
        c.group.position.copy(focus).add(new THREE.Vector3((n - 1) * renderCfg.warm.spacing, 0, 0));
        c.secondary(0, 0);
        // Lids and the open mouth are hidden at rest; show them so their shaders compile too.
        c.group.traverse((o) => { if (o.isMesh && !o.isSkinnedMesh) o.visible = true; });
        gfx.scene.add(c.group);
        return c;
      });
      // Let the running loop draw them: the scene pass draws once per loop frame, so a direct
      // gfx.render() here drew nothing and compiled nothing.
      const td = performance.now();
      buildMs += td - tb;
      await drawnFrames(renderCfg.warm.frames);
      drawMs += performance.now() - td;
      for (const c of built) releaseCreature(c);
    }
    // The night sky (stars, moon, twilight) first drew at the first dusk and froze that frame
    // for ~100 ms; draw it once here, behind the loading screen.
    const hour = sky.hour;
    for (const h of renderCfg.warm.hours) {
      sky.hour = h;
      sky.update(focus);
      sky.refreshEnvironment();
      await drawnFrames(renderCfg.warm.frames);
    }
    timings.warmBuild = Math.round(buildMs);
    timings.warmCreatureDraw = Math.round(drawMs);
    sky.hour = hour;
    sky.update(focus);
    sky.refreshEnvironment();
    game.flying = wasFlying;
    cam.position.copy(saved.pos);
    cam.quaternion.copy(saved.quat);
  };
  gfx.grade.snap(field.zoneAt(player.position.x, player.position.z)?.id ?? null);
  battle.warm();
  timings.total = Math.round(performance.now() - bootStart);
  console.info('[wildbond] booted', gfx.backend, timings, 'terrain layout', physics.terrain.layout, 'err', physics.terrain.error.toFixed(3));
  // The loop runs for a moment under the loading screen first: warming before the first real frames
  // compiled variants that play never used (some per-frame state settles in those frames).
  loop.start();
  await new Promise((resolve) => setTimeout(resolve, renderCfg.warm.settleMs));
  await step(renderCfg.warm.label, 'warm', warm);
  live.zoneFx.hide();
  bootEl.classList.add('gone');
  setTimeout(() => bootEl.remove(), 900);

  // The title, unless a "new game" just reloaded the page to start fresh.
  // `?notitle` skips it for automated checks (scripts/browser.mjs opens the game that way).
  let skipTitle = new URLSearchParams(window.location.search).has('notitle');
  try { skipTitle ||= sessionStorage.getItem('wildbond.skipTitle') === '1'; sessionStorage.removeItem('wildbond.skipTitle'); } catch { /* storage blocked */ }
  // First run: measure the GPU at the title and keep the tier that suits it (a reload applies it).
  if (!skipTitle && !qualityChosen) {
    const ms = await bench(gfx);
    const pick = pickTier(ms);
    console.info('[wildbond] graphics bench', ms, 'ms ->', pick);
    screens.settings.graphics = pick;
    saveSettings(screens.settings);
    if (pick !== quality) { window.location.reload(); return; }
  }
  if (!skipTitle) {
    const wasFlying = game.flying;
    const wildWas = wild.enabled;
    game.flying = true;
    wild.enabled = false;
    player.frozen = true;
    game.atTitle = true;
    const choice = await screens.title(!!save);
    game.atTitle = false;
    if (choice === 'new' && save) {
      try { sessionStorage.setItem('wildbond.skipTitle', '1'); } catch { /* storage blocked */ }
      game.newGame();
      return;
    }
    game.flying = wasFlying;
    wild.enabled = wildWas;
    player.frozen = false;
    gfx.grade.snap(field.zoneAt(player.position.x, player.position.z)?.id ?? null);
  }
  // The save on file was damaged and the backup copy loaded instead: say so (save-systems playbook).
  if (save && slotStatus() === 'restored') game.notify(story.screens.restoredNotice, 7);
  if (!party.length) {
    wild.enabled = false;
    player.frozen = true;
    input.pointerLock = false;
    prologue.open().then(hatch);
  }
}

boot().catch((err) => {
  console.error(err);
  statusEl.textContent = 'The valley failed to wake';
  const detail = document.createElement('p');
  detail.className = 'error';
  detail.textContent = err && err.message ? err.message : String(err);
  statusEl.after(detail);
});
