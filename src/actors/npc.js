// Emberwick's villagers (POLISH-PLAN P8 / HANDOFF E3): the apprentice rig in other clothes,
// idling at their spot, turning to face the apprentice when close, and speaking a few lines
// through the dialogue box when the player presses E beside them.
import * as THREE from 'three/webgpu';
import { buildApprentice } from '../art/apprentice.js';
import { Animator } from '../anim/animator.js';
import cfg from '../../data/npcs.json';

export class Villagers {
  constructor({ scene, field, physics }) {
    this.list = cfg.villagers.map((v) => {
      const built = buildApprentice({ palette: v.palette, height: v.height, villager: true });
      const [x, z] = v.at;
      built.group.position.set(x, field.heightAt(x, z), z);
      const facing = THREE.MathUtils.degToRad(v.facing);
      built.group.rotation.y = facing;
      scene.add(built.group);
      physics.addCylinder({ x, y: built.group.position.y + 0.9, z }, 0.9, 0.35);
      const anim = new Animator(built.group, built.clips, 0.25);
      anim.set('idle', { speed: 0.8 + Math.random() * 0.4 });
      return { spec: v, built, anim, rest: facing, yaw: facing, head: built.bones.get('head') };
    });
  }

  /** The villager within talking range of `pos`, if any. */
  near(pos) {
    let best = null;
    for (const n of this.list) {
      const d = n.built.group.position.distanceTo(pos);
      if (d < cfg.talkRadius && (!best || d < best.d)) best = { n, d };
    }
    return best ? best.n : null;
  }

  update(dt, playerPos, cameraPos = playerPos) {
    for (const n of this.list) {
      const g = n.built.group;
      // Out of sight of the village, a villager costs nothing: hidden and not animated.
      g.visible = g.position.distanceTo(cameraPos) < cfg.drawDistance;
      if (!g.visible) continue;
      n.anim.update(dt);
      const d = Math.hypot(playerPos.x - g.position.x, playerPos.z - g.position.z);
      // Turn toward the apprentice when they come close; drift back to the post otherwise.
      const want = d < cfg.noticeRadius ? Math.atan2(playerPos.x - g.position.x, playerPos.z - g.position.z) : n.rest;
      let diff = want - n.yaw;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      n.yaw += diff * (1 - Math.exp(-cfg.turnRate * dt));
      g.rotation.y = n.yaw;
    }
  }
}

/** A bottom-of-screen dialogue box: name plate, one line at a time, E or Enter to advance. */
export class Dialogue {
  constructor(ui) {
    this.el = document.createElement('div');
    this.el.className = 'dialogue';
    this.el.hidden = true;
    this.el.innerHTML = '<div class="dl-name"></div><div class="dl-line"></div><div class="dl-hint"></div>';
    ui.appendChild(this.el);
    this.active = false;
  }

  open(name, lines, hint) {
    this.lines = lines;
    this.i = 0;
    this.active = true;
    this.el.hidden = false;
    this.el.querySelector('.dl-name').textContent = name;
    this.el.querySelector('.dl-hint').textContent = hint;
    this.show();
  }

  show() { this.el.querySelector('.dl-line').textContent = this.lines[this.i]; }

  /** Returns true once the conversation has ended this frame. */
  handleInput(input) {
    if (input.pressed('cancel')) { this.close(); return true; }
    if (input.pressed('interact') || input.pressed('confirm')) {
      this.i += 1;
      if (this.i >= this.lines.length) { this.close(); return true; }
      this.show();
    }
    return false;
  }

  close() {
    this.active = false;
    this.el.hidden = true;
  }
}
