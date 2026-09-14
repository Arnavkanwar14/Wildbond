// The lineup: every creature side by side on the square, idling, with its name and type.
// The plan requires this before battle uses any creature, because style consistency across a
// procedural roster can only be judged as a group. Toggle with L.
import * as THREE from 'three/webgpu';
import { buildCreature, SPECIES_IDS } from '../art/creatures.js';
import { Animator } from '../anim/animator.js';

// Between the lodge and the hearth, viewed from the lodge side: from the south the hearth stood
// between the camera and the creatures. Rows run away from the camera.
const SPOT = { x: 18, z: 140, spacing: 2.2, rowGap: 2.6, perRow: 4, camBack: 5, camHeight: 5.5 };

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

    const rows = Math.ceil(count / SPOT.perRow);
    SPECIES_IDS.forEach((id, i) => {
      const c = buildCreature(id);
      const row = Math.floor(i / SPOT.perRow);
      const inRow = Math.min(SPOT.perRow, count - row * SPOT.perRow);
      const col = i - row * SPOT.perRow;
      const x = SPOT.x + (col - (inRow - 1) / 2) * SPOT.spacing;
      const z = SPOT.z + row * SPOT.rowGap;
      c.group.position.set(x, this.field.heightAt(x, z), z);
      c.group.rotation.y = Math.PI - 0.65;   // toward the camera, three-quarter: head-on hides a quadruped's body
      this.scene.add(c.group);
      const anim = new Animator(c.group, c.clips, 0.2);
      anim.set('idle');
      const label = document.createElement('div');
      label.className = 'lineup-label';
      label.innerHTML = `<b>${c.spec.name}</b><span class="t-${c.spec.type}">${c.spec.type}</span>`;
      this.labels.appendChild(label);
      this.entries.push({ c, anim, label, x, z });
    });

    const depth = (rows - 1) * SPOT.rowGap;
    const mid = new THREE.Vector3(SPOT.x, y + 0.3, SPOT.z + depth / 2);
    this.fly.lookFrom(new THREE.Vector3(SPOT.x, y + SPOT.camHeight, SPOT.z - SPOT.camBack), mid);
  }

  /** Frames one creature closely, for judging detail. */
  focus(index) {
    const e = this.entries[index];
    if (!e) return;
    const y = e.c.group.position.y;
    const h = e.c.height;
    this.fly.lookFrom(new THREE.Vector3(e.x + 0.35, y + h * 0.75, e.z - Math.max(1.1, h * 1.9)), new THREE.Vector3(e.x, y + h * 0.42, e.z));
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
      v.set(e.x, e.c.group.position.y + e.c.height + 0.12, e.z).project(camera);
      e.label.style.transform = `translate(-50%, -100%) translate(${(v.x * 0.5 + 0.5) * window.innerWidth}px, ${(-v.y * 0.5 + 0.5) * window.innerHeight}px)`;
    }
  }
}
