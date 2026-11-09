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

  /** The lines a villager says now: the first `say` set whose condition holds, else `lines`. */
  linesFor(spec, game) {
    const holds = (when) => {
      if (when === 'calmed') return !!game.flags.guardianCalmed;
      if (when === 'night') return !!game.sky?.isNight;
      if (when === 'rain') return game.weather === 'rain';
      if (when.startsWith('gate:')) return !!game.flags.gates?.[when.slice(5)];
      return false;
    };
    return (spec.say ?? []).find((s) => holds(s.when))?.lines ?? spec.lines;
  }

  update(dt, playerPos, cameraPos = playerPos) {
    for (const n of this.list) {
      const g = n.built.group;
      // Out of sight of the village, a villager costs nothing: hidden and not animated.
      g.visible = g.position.distanceTo(cameraPos) < cfg.drawDistance;
      if (!g.visible) continue;
      n.anim.update(dt);
      // Nod along while their line types out (the idle clip keys the head, so this never builds up).
      if (n.speaking && n.head) n.head.rotation.x += Math.sin(performance.now() / 1000 * cfg.dialogue.nod.rate) * cfg.dialogue.nod.amount;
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

/**
 * A bottom-of-screen dialogue box: name plate, one line at a time typed out with the speaker's
 * voice blips, E or Enter to show the rest of a line and then to advance. With a villager and a
 * camera it also frames the villager over the apprentice's shoulder, behind letterbox bars.
 */
export class Dialogue {
  constructor(ui, game = null) {
    this.game = game;
    this.el = document.createElement('div');
    this.el.className = 'dialogue';
    this.el.hidden = true;
    this.el.innerHTML = '<div class="dl-name"></div><div class="dl-line"></div><div class="dl-hint"></div>';
    ui.appendChild(this.el);
    this.bars = document.createElement('div');
    this.bars.className = 'dl-bars';
    this.bars.hidden = true;
    ui.appendChild(this.bars);
    this.active = false;
    this.shown = 0;
  }

  open(name, lines, hint, villager = null) {
    this.lines = lines;
    this.i = 0;
    this.active = true;
    this.villager = villager;
    this.el.hidden = false;
    this.bars.hidden = !villager;
    this.el.querySelector('.dl-name').textContent = name;
    this.el.querySelector('.dl-hint').textContent = hint;
    if (villager) this.frame(villager);
    this.show();
  }

  /** The close-up: over the apprentice's shoulder, looking at the villager's face. */
  frame(n) {
    const cam = this.game?.player?.cam;
    if (!cam) return;
    const S = cfg.dialogue.shot;
    const head = n.head.getWorldPosition(new THREE.Vector3());
    const me = this.game.player.position.clone();
    me.y = head.y;
    const back = me.clone().sub(head).setY(0).normalize();
    const side = new THREE.Vector3(back.z, 0, -back.x);
    cam.shot = { pos: me.addScaledVector(back, S.back).addScaledVector(side, S.side).add(new THREE.Vector3(0, S.up, 0)), look: head, ease: S.ease };
  }

  show() {
    this.typed = 0;
    this.started = performance.now();
    this.el.querySelector('.dl-line').textContent = '';
    if (this.villager) this.villager.speaking = true;
  }

  /** Types the current line out; returns true while letters are still to come. */
  type() {
    const line = this.lines[this.i];
    const ms = cfg.dialogue.typeMs[this.game?.screens?.settings.textSpeed] ?? cfg.dialogue.typeMs.normal;
    const want = ms > 0 ? Math.min(line.length, Math.floor((performance.now() - this.started) / ms)) : line.length;
    if (want > this.typed) {
      const voice = this.villager?.spec.voice;
      for (let k = this.typed; k < want; k += 1) {
        if (voice && ms > 0 && k % cfg.dialogue.blipEvery === 0 && /\w/.test(line[k])) this.game.sfx?.play(voice.recipe, { pitch: voice.pitch * (0.94 + Math.random() * 0.12) });
      }
      this.typed = want;
      this.el.querySelector('.dl-line').textContent = line.slice(0, want);
      this.shown += want === line.length ? 1 : 0;
    }
    if (this.villager) this.villager.speaking = this.typed < line.length;
    return this.typed < line.length;
  }

  /** Returns true once the conversation has ended this frame. */
  handleInput(input) {
    const typing = this.type();
    if (input.pressed('cancel')) { this.close(); return true; }
    if (input.pressed('interact') || input.pressed('confirm')) {
      if (typing) {
        this.started = -Infinity;   // show the rest of the line now
        this.type();
        return false;
      }
      this.i += 1;
      if (this.i >= this.lines.length) { this.close(); return true; }
      this.show();
    }
    return false;
  }

  close() {
    this.active = false;
    this.el.hidden = true;
    this.bars.hidden = true;
    if (this.villager) this.villager.speaking = false;
    if (this.game?.player?.cam) this.game.player.cam.shot = null;
    this.villager = null;
  }
}
