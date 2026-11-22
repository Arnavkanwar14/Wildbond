// Vaelgrim, the Guardian (HANDOFF G3). It sleeps on the Sealed Shrine's dais beneath the broken
// seal until the apprentice wakes it with E. The fight is a scripted battle (not sealable, no
// fleeing) whose phases snap the chains that hold it (src/battle/engine.js `phases`). Calming it
// sets `flags.guardianCalmed` and plays the epilogue: a dawn fly-over with text cards, then the
// title. Layout and text in data/guardian.json; the dais in data/landmarks.json.
import * as THREE from 'three/webgpu';
import { takeCreature, releaseCreature } from '../art/creatures.js';
import { Animator } from '../anim/animator.js';
import cfg from '../../data/guardian.json';
import landmarks from '../../data/landmarks.json';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

export class Guardian {
  constructor(game, ui) {
    this.game = game;
    const [x, z] = landmarks.shrine.at;
    this.centre = V(x, game.field.heightAt(x, z), z);
    this.time = 0;
    this.epilogue = null;
    this.cards = document.createElement('div');
    this.cards.className = 'epilogue';
    this.cards.hidden = true;
    ui.appendChild(this.cards);
    if (!this.calmed) this.sleep();
    // The pillar of light over the shrine reads the gates and the guardian from the game's flags.
    game.landmarks.beacon.watch(game);
  }

  get calmed() { return !!this.game.flags.guardianCalmed; }

  /** Lays Vaelgrim on the dais top, facing the road up to the shrine. */
  sleep() {
    const built = takeCreature(cfg.species);
    const top = this.centre.y - 0.3 + landmarks.shrine.steps.at(-1)[1];
    built.group.position.set(this.centre.x, top, this.centre.z);
    built.group.rotation.y = Math.PI * 0.75;
    this.game.gfx.scene.add(built.group);
    this.built = built;
    this.anim = new Animator(built.group, built.clips, 0.2);
    this.anim.set('idle', { speed: 0.4 });
  }

  /** The prompt when the apprentice stands by the dais with a creature able to fight. */
  near(pos) {
    if (this.calmed || !this.built?.group.visible) return null;
    if (Math.hypot(pos.x - this.centre.x, pos.z - this.centre.z) > cfg.radius) return null;
    return { text: cfg.text.prompt };
  }

  /** Starts the guardian battle just off the dais, on the side the apprentice came from. */
  begin() {
    const g = this.game;
    const p = g.player.position;
    const dir = V(p.x - this.centre.x, 0, p.z - this.centre.z);
    if (dir.lengthSq() < 0.01) dir.set(0, 0, 1);
    dir.normalize();
    const at = (d) => { const v = this.centre.clone().addScaledVector(dir, d); v.y = g.field.heightAt(v.x, v.z); return v; };
    g.player.placeAt(at(cfg.playerAt), Math.atan2(-dir.x, -dir.z));
    const creature = { speciesId: cfg.species, level: cfg.level, position: at(cfg.standOff), group: this.built.group };
    return g.modes.set('battle', { creature, guardian: cfg });
  }

  /** After the battle: a calmed guardian leaves the dais, and the epilogue begins. */
  afterBattle() {
    if (!this.calmed || !this.built) return;
    this.anim.mixer.stopAllAction();
    releaseCreature(this.built);
    this.built = null;
    this.startEpilogue();
  }

  startEpilogue() {
    const g = this.game;
    const E = cfg.epilogue;
    this.epilogue = { t: 0, shown: -1, wild: g.wild.enabled };
    g.flying = true;
    g.wild.enabled = false;
    g.player.frozen = true;
    g.sky.hour = E.hour;
    g.screens.hideBanner();
    g.save();
    this.cards.hidden = false;
    this.cards.textContent = '';
  }

  /** Per explore frame. Returns true while the epilogue owns the screen. */
  update(dt) {
    if (this.built) {
      this.time += dt;
      this.anim.update(dt);
      this.built.secondary(this.time, 0);
    }
    const e = this.epilogue;
    if (!e) return false;
    const g = this.game;
    const E = cfg.epilogue;
    e.t += dt;
    const k = Math.min(1, e.t / E.seconds);
    g.sky.hour = E.hour + k * (E.hourEnd - E.hour);
    // The camera glides along the path (Catmull-Rom through its points), always above the ground.
    const curve = this.curve ??= new THREE.CatmullRomCurve3(E.path.map(([x, y, z]) => V(x, y, z)));
    const pos = curve.getPoint(k * k * (3 - 2 * k));
    pos.y = Math.max(pos.y, g.field.heightAt(pos.x, pos.z) + 20);
    g.fly.lookFrom(pos, V(...E.look));
    const card = E.cards.findLastIndex((c) => e.t >= c.at);
    if (card !== e.shown) {
      e.shown = card;
      this.cards.classList.remove('in');
      void this.cards.offsetWidth;
      this.cards.textContent = card >= 0 ? E.cards[card].text : '';
      this.cards.classList.add('in');
    }
    if (k >= 1) this.endEpilogue();
    return true;
  }

  async endEpilogue() {
    const g = this.game;
    const wildWas = this.epilogue.wild;
    this.epilogue = null;
    this.cards.hidden = true;
    const choice = await g.screens.title(true);
    if (choice === 'new') { g.newGame(); return; }
    g.flying = false;
    g.wild.enabled = wildWas;
    g.player.frozen = false;
  }
}
