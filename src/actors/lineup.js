// The lineup: every creature side by side on the square, idling, with its name and type.
// The plan requires this before battle uses any creature, because style consistency across a
// procedural roster can only be judged as a group. Toggle with L.
import * as THREE from 'three/webgpu';
import { buildCreature, SPECIES_IDS } from '../art/creatures.js';
import { Animator } from '../anim/animator.js';

const SPOT = { x: 18, z: 146, spacing: 1.7 };

export class Lineup {
  constructor({ scene, field, fly, ui }) {
    this.scene = scene;
    this.field = field;
    this.fly = fly;
    this.ui = ui;
    this.active = false;
    this.entries = [];
    this.time = 0;
  }

  toggle() {
    if (this.active) this.close(); else this.open();
    return this.active;
  }

  open() {
    this.active = true;
    const count = SPECIES_IDS.length;
    const y = this.field.heightAt(SPOT.x, SPOT.z);
    this.labels = document.createElement('div');
    this.labels.className = 'lineup-labels';
    this.ui.appendChild(this.labels);

    SPECIES_IDS.forEach((id, i) => {
      const c = buildCreature(id);
      const x = SPOT.x + (i - (count - 1) / 2) * SPOT.spacing;
      c.group.position.set(x, y, SPOT.z);
      c.group.rotation.y = -0.65;   // three-quarter view: head-on hides a quadruped's body
      this.scene.add(c.group);
      const anim = new Animator(c.group, c.clips, 0.2);
      anim.set('idle');
      const label = document.createElement('div');
      label.className = 'lineup-label';
      label.innerHTML = `<b>${c.spec.name}</b><span class="t-${c.spec.type}">${c.spec.type}</span>`;
      this.labels.appendChild(label);
      this.entries.push({ c, anim, label, x });
    });

    const mid = new THREE.Vector3(SPOT.x, y + 0.35, SPOT.z);
    const back = Math.max(2.0, count * SPOT.spacing * 0.5);
    this.fly.lookFrom(new THREE.Vector3(SPOT.x, y + 0.75, SPOT.z + back), mid);
  }

  /** Frames one creature closely, for judging detail. */
  focus(index) {
    const e = this.entries[index];
    if (!e) return;
    const y = e.c.group.position.y;
    const h = e.c.height;
    this.fly.lookFrom(new THREE.Vector3(e.x + 0.35, y + h * 0.75, SPOT.z + Math.max(1.1, h * 1.9)), new THREE.Vector3(e.x, y + h * 0.42, SPOT.z));
  }

  close() {
    this.active = false;
    for (const e of this.entries) this.scene.remove(e.c.group);
    this.entries = [];
    this.labels?.remove();
  }

  /** Cycles each creature through its clips so every animation can be judged. */
  play(name) {
    for (const e of this.entries) e.anim.has(name) && (name === 'idle' || name === 'walk' || name === 'run' ? e.anim.set(name) : e.anim.play(name, { force: true }));
  }

  update(dt, camera) {
    if (!this.active) return;
    this.time += dt;
    const v = new THREE.Vector3();
    for (const e of this.entries) {
      e.anim.update(dt);
      e.c.secondary(this.time, 0);
      v.set(e.x, e.c.group.position.y + e.c.height + 0.12, SPOT.z).project(camera);
      e.label.style.transform = `translate(-50%, -100%) translate(${(v.x * 0.5 + 0.5) * window.innerWidth}px, ${(-v.y * 0.5 + 0.5) * window.innerHeight}px)`;
    }
  }
}
