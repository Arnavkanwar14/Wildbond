// Boot: renderer, valley, physics, sky, then the loop. Each step reports to the boot screen
// so a slow or failing step is visible instead of a black page.
import * as THREE from 'three/webgpu';
import hearthvale from '../data/hearthvale.json';
import { createRenderer } from './render/renderer.js';
import { buildHeightfield } from './world/heightfield.js';
import { buildSurfaces } from './art/surfaces.js';
import { buildTerrain } from './world/terrain.js';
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
import { buildRiver } from './world/river.js';
import { Player } from './actors/player.js';
import { buildVillage } from './world/village.js';
import { Lineup } from './actors/lineup.js';
import { WildSpawner } from './actors/wild.js';
import { Companion } from './actors/companion.js';
import { Sfx } from './audio/sfx.js';
import { BattleMode } from './battle/controller.js';
import { roster, progression } from './battle/data.js';

const bootEl = document.getElementById('boot');
const statusEl = document.getElementById('boot-status');
const timings = {};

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

async function boot() {
  const bootStart = performance.now();
  const gfx = await step('Preparing the renderer', 'renderer', () => createRenderer(document.getElementById('view')));
  const field = await step('Shaping Hearthvale', 'heightfield', () => buildHeightfield(hearthvale));
  const surfaces = await step('Painting the ground', 'surfaces', () => buildSurfaces());
  await step('Laying the valley floor', 'terrain', () => buildTerrain(field, surfaces, gfx.scene));
  const physics = await step('Settling the earth', 'physics', async () => {
    const p = await createPhysics();
    p.addTerrain(field, hearthvale.physicsSegments);
    return p;
  });
  const village = await step('Building Emberwick', 'village', () => buildVillage(field, gfx.scene, physics));
  const fieldTex = await step('Reading the land', 'fieldTextures', () => buildFieldTextures(field, village.footprints));
  const forest = await step('Growing the forests', 'forest', () => buildForest(field, gfx.scene, physics));
  const grass = await step('Sowing the meadows', 'grass', () => buildGrass(fieldTex, gfx.scene));
  const river = await step('Filling Silverrun', 'river', () => buildRiver(field, gfx.scene));
  const sky = await step('Raising the sky', 'sky', () => new Sky(gfx));

  const input = new Input(gfx.renderer.domElement);
  const fly = new FlyCam(gfx.camera, input, field);
  fly.frameZone({ centre: [30, 60], radius: [150, 150] }, 1.05, 0.28);
  const player = await step('Waking the apprentice', 'player', () => new Player({
    scene: gfx.scene, physics, input, field, camera: gfx.camera, spawn: hearthvale.spawn,
  }));

  // Until the egg prologue exists (Stage 6), the party is a fixed trio and the lead follows you.
  const party = progression.debugParty.species.map((id) => roster.create(id, progression.debugParty.level));
  const lineup = new Lineup({ scene: gfx.scene, field, fly, ui: document.getElementById('ui') });
  const companion = new Companion({ scene: gfx.scene, field, player, speciesId: party[0].speciesId });
  const wild = new WildSpawner({ scene: gfx.scene, field, sky });
  const sfx = new Sfx();
  const modes = new Modes();

  const game = {
    gfx, field, physics, sky, input, fly, timings, THREE, forest, grass, river, player, village, lineup, companion, wild,
    sfx, modes, party, storage: [], inventory: { sealCards: progression.startingSealCards }, spawn: hearthvale.spawn,
    flying: false,
  };
  const battle = new BattleMode(game);
  game.battle = battle;

  modes.register('explore', {
    update(dt) {
      if (input.pressed('flycam')) {
        game.flying = !game.flying;
        if (game.flying) fly.lookFrom(gfx.camera.position.clone(), player.position.clone().add(new THREE.Vector3(0, 1.5, 0)));
      }
      if (input.pressed('lineup')) game.flying = lineup.toggle();
      if (game.flying) fly.update(dt);
      else player.update(dt);
      if (!lineup.active) {
        companion.update(dt);
        wild.update(dt, player);
      }
    },
    render(alpha, frameDt) {
      if (!game.flying) player.render(alpha, frameDt, sky.isNight);
      lineup.update(frameDt, gfx.camera);
    },
  });
  modes.register('battle', {
    enter: (payload) => battle.enter(payload),
    exit: () => battle.exit(),
    update(dt) {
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
    if (modes.name !== 'explore' || game.flying || lineup.active) return;
    modes.set('battle', event);
  });

  /** Starts a battle with a creature placed just ahead of the apprentice (checks and debugging). */
  game.debugBattle = (speciesId, level = 4, opening = null) => {
    const f = player.facing;
    const at = player.position.clone().add(new THREE.Vector3(Math.sin(f), 0, Math.cos(f)).multiplyScalar(2.4));
    const creature = wild.spawnAt(speciesId, level, at);
    creature.engaged = true;
    return modes.set('battle', { creature, ambush: opening === 'ambush', charged: opening === 'charged' });
  };

  const loop = new Loop({
    update(dt) {
      input.pollGamepad();
      if (input.pressed('debug')) debug.toggle();
      modes.update(dt);
      sky.advance(dt);
      village.update(dt, sky.isNight);
      physics.step(dt);
      player.afterStep();
      input.endFrame();
    },
    render(alpha, frameDt) {
      modes.render(alpha, frameDt);
      sky.update(game.flying ? gfx.camera.position : player.position);
      grass.update(gfx.camera.position, sky.sunDir);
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
  debug.toggle(true);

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
        grass.update(gfx.camera.position, sky.sunDir);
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
  window.wildbond = game;

  await modes.set('explore');
  sky.update(gfx.camera.position);
  battle.warm();
  timings.total = Math.round(performance.now() - bootStart);
  console.info('[wildbond] booted', gfx.backend, timings, 'terrain layout', physics.terrain.layout, 'err', physics.terrain.error.toFixed(3));
  loop.start();
  bootEl.classList.add('gone');
  setTimeout(() => bootEl.remove(), 900);
}

boot().catch((err) => {
  console.error(err);
  statusEl.textContent = 'The valley failed to wake';
  const detail = document.createElement('p');
  detail.className = 'error';
  detail.textContent = err && err.message ? err.message : String(err);
  statusEl.after(detail);
});
