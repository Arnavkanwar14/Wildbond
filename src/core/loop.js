// Fixed-timestep simulation, variable-rate rendering.
//
// Physics and gameplay advance in equal steps so a creature's behaviour, a timing window and
// the character controller do not change with frame rate. Rendering runs once per display
// frame and receives `alpha`, the fraction into the next step, for interpolation.
import timing from '../../data/timing.json';

export class Loop {
  constructor({ update, render }) {
    this.update = update;
    this.render = render;
    this.step = 1 / timing.simHz;
    this.maxSteps = timing.maxStepsPerFrame;
    this.accumulator = 0;
    this.last = 0;
    this.running = false;
    this.time = 0;          // simulated seconds since start
    this.frameMs = 0;       // wall time of the last full frame
    this.simMs = 0;
    this.renderMs = 0;
    this.tick = this.tick.bind(this);
  }

  start() {
    this.running = true;
    this.last = performance.now();
    requestAnimationFrame(this.tick);
  }

  stop() { this.running = false; }

  tick(now) {
    if (!this.running) return;
    const frameStart = performance.now();
    // Clamp the gap after a tab switch or a breakpoint, or the simulation would try to
    // catch up minutes of time in one frame.
    // Also clamp at 0: the first frame after start() can carry a timestamp from before start()
    // (a long boot frame), and that negative gap froze the simulation for ~2 s after every load.
    const elapsed = Math.max(0, Math.min((now - this.last) / 1000, timing.maxFrameGap));
    this.last = now;
    this.accumulator += elapsed;

    const simStart = performance.now();
    let steps = 0;
    while (this.accumulator >= this.step && steps < this.maxSteps) {
      this.update(this.step, this.time);
      this.time += this.step;
      this.accumulator -= this.step;
      steps += 1;
    }
    if (steps === this.maxSteps) this.accumulator = 0;   // drop the backlog rather than spiral
    this.simMs = performance.now() - simStart;

    const renderStart = performance.now();
    this.render(this.accumulator / this.step, elapsed);
    this.renderMs = performance.now() - renderStart;
    this.frameMs = performance.now() - frameStart;

    requestAnimationFrame(this.tick);
  }

  /**
   * Advances the simulation by `seconds` synchronously, rendering once at the end.
   * requestAnimationFrame never fires in a hidden tab, so this is how tests drive the game.
   */
  advance(seconds, { render = true } = {}) {
    const steps = Math.round(seconds / this.step);
    for (let i = 0; i < steps; i += 1) {
      this.update(this.step, this.time);
      this.time += this.step;
    }
    if (render) this.render(0, seconds);
  }
}
