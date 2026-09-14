// A small animation state machine over three's AnimationMixer.
//
// Looping states cross-fade into each other; one-shots (a card throw, a brace) play through,
// then hand control back to whatever looping state was active. Nothing here waits on an
// animation frame when the tab is hidden, so gameplay can never stall on an animation.
import * as THREE from 'three/webgpu';

export class Animator {
  constructor(root, clips, fade = 0.2) {
    this.mixer = new THREE.AnimationMixer(root);
    this.fade = fade;
    this.actions = new Map();
    for (const c of clips) this.actions.set(c.name, this.mixer.clipAction(c));
    this.state = null;
    this.current = null;
    this.oneShot = null;
  }

  has(name) { return this.actions.has(name); }

  /** Cross-fades to a looping state. Calling it with the active state only updates speed. */
  set(name, { speed = 1, fade = this.fade } = {}) {
    const next = this.actions.get(name);
    if (!next) return;
    if (this.state === name) { next.timeScale = speed; return; }
    this.state = name;
    if (this.oneShot) { this.pending = { name, speed }; return; }
    next.enabled = true;
    next.setLoop(THREE.LoopRepeat, Infinity);
    next.timeScale = speed;
    next.reset().play();
    if (this.current && this.current !== next) next.crossFadeFrom(this.current, fade, true);
    this.current = next;
  }

  /** Plays a clip once over the current state, then returns to it. */
  /** `hold` leaves the clip on its last frame instead of returning to the loop (a faint). */
  play(name, { speed = 1, fade = 0.1, force = false, hold = false } = {}) {
    const action = this.actions.get(name);
    if (!action) return Promise.resolve();
    // Gameplay must never wait on a clip a hidden tab will not advance; visual tools can force it.
    if (!force && typeof document !== 'undefined' && document.hidden) return Promise.resolve();
    action.reset();
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
    action.timeScale = speed;
    action.enabled = true;
    action.play();
    if (this.current) action.crossFadeFrom(this.current, fade, true);
    this.oneShot = action;
    return new Promise((resolve) => {
      const done = (event) => {
        if (event.action !== action) return;
        this.mixer.removeEventListener('finished', done);
        this.oneShot = null;
        if (hold) { resolve(); return; }
        const back = this.pending ? this.pending : { name: this.state, speed: this.current ? this.current.timeScale : 1 };
        this.pending = null;
        const base = this.actions.get(back.name);
        if (base) {
          base.enabled = true;
          base.setLoop(THREE.LoopRepeat, Infinity);
          base.timeScale = back.speed;
          base.reset().play();
          base.crossFadeFrom(action, fade, true);
          this.current = base;
        }
        resolve();
      };
      this.mixer.addEventListener('finished', done);
    });
  }

  update(dt) { this.mixer.update(dt); }
}
