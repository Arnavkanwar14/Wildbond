// The debug overlay (` or F3). It shows what the plan's success criteria are measured in:
// frame time, where it goes, and what the GPU is being asked to draw.

export class Debug {
  constructor(el, gfx, loop) {
    this.el = el;
    this.gfx = gfx;
    this.loop = loop;
    this.visible = false;
    this.lastText = 0;
    this.frames = 0;
    this.fpsWindowStart = performance.now();
    this.fps = 0;
    this.gpuMs = null;
    this.gpuPending = false;
    this.extra = () => [];
    this.frameSamples = [];
  }

  toggle(force) {
    this.visible = force === undefined ? !this.visible : force;
    this.el.hidden = !this.visible;
  }

  /** Extra lines from whatever mode is running: position, zone, time of day. */
  setExtra(fn) { this.extra = fn; }

  frame() {
    this.frames += 1;
    this.frameSamples.push(this.loop.frameMs);
    if (this.frameSamples.length > 240) this.frameSamples.shift();

    const now = performance.now();
    if (now - this.fpsWindowStart >= 500) {
      this.fps = Math.round((this.frames * 1000) / (now - this.fpsWindowStart));
      this.frames = 0;
      this.fpsWindowStart = now;
    }

    if (this.visible && !this.gpuPending && this.frames % 30 === 0) {
      this.gpuPending = true;
      this.gfx.gpuTime().then((ms) => { this.gpuMs = ms; this.gpuPending = false; })
        .catch(() => { this.gpuPending = false; });
    }

    if (!this.visible || now - this.lastText < 250) return;
    this.lastText = now;
    const info = this.gfx.renderer.info.render;
    const sorted = [...this.frameSamples].sort((a, b) => a - b);
    const p95 = sorted.length ? sorted[Math.floor(sorted.length * 0.95)] : 0;
    const warn = p95 > 16.7 ? ' class="warn"' : '';
    const lines = [
      `<b>${this.gfx.backend}</b>  ${this.fps} fps`,
      `cpu frame ${this.loop.frameMs.toFixed(1)} ms  <span${warn}>p95 ${p95.toFixed(1)}</span>`,
      `  sim ${this.loop.simMs.toFixed(2)}  render ${this.loop.renderMs.toFixed(2)}`,
      `gpu ${this.gpuMs === null ? '—' : this.gpuMs.toFixed(2) + ' ms'}`,
      `draws ${info.drawCalls}  tris ${info.triangles.toLocaleString()}`,
      ...this.extra(),
    ];
    this.el.innerHTML = lines.join('\n');
  }

  /** Median and p95 of recent frames, for scripted checks. */
  stats() {
    const sorted = [...this.frameSamples].sort((a, b) => a - b);
    return {
      backend: this.gfx.backend,
      medianMs: sorted[Math.floor(sorted.length / 2)] || 0,
      p95Ms: sorted[Math.floor(sorted.length * 0.95)] || 0,
      drawCalls: this.gfx.renderer.info.render.drawCalls,
      triangles: this.gfx.renderer.info.render.triangles,
    };
  }
}
