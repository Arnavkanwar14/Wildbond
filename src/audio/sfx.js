// Synthesised sound effects. Every sound is a recipe in data/sfx.json - tone and noise layers with
// envelopes and filter sweeps - so nothing ships as an audio file. Browsers only allow audio after
// a key or click, so the context is created on the first one.
import recipes from '../../data/sfx.json';

export class Sfx {
  constructor() {
    this.ctx = null;
    this._volume = 1;
    const unlock = () => this.unlock();
    window.addEventListener('keydown', unlock);
    window.addEventListener('pointerdown', unlock);
  }

  /** The effects volume, 0..1 (settings). */
  get volume() { return this._volume; }
  set volume(v) {
    this._volume = v;
    if (this.master) this.master.gain.value = recipes.master * v;
  }

  unlock() {
    if (!this.ctx) {
      const Context = window.AudioContext || window.webkitAudioContext;
      if (!Context) return;
      this.ctx = new Context();
      this.master = this.ctx.createGain();
      this.master.gain.value = recipes.master * this._volume;
      const limiter = this.ctx.createDynamicsCompressor();
      this.master.connect(limiter).connect(this.ctx.destination);
      const length = this.ctx.sampleRate;
      this.noise = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  /** Plays a voice. `pitch` scales every frequency, `gain` every layer, `delay` is in seconds. */
  play(name, { pitch = 1, gain = 1, delay = 0 } = {}) {
    const voice = recipes.voices[name];
    if (!voice || !this.ctx || this.ctx.state !== 'running') return;
    const t0 = this.ctx.currentTime + delay;
    for (const layer of voice) this.layer(layer, t0, pitch, gain);
  }

  layer(l, t0, pitch, gain) {
    const ctx = this.ctx;
    const start = t0 + (l.delay || 0);
    const end = start + l.dur;
    let source;
    if (l.noise) {
      source = ctx.createBufferSource();
      source.buffer = this.noise;
      source.loop = true;
    } else {
      source = ctx.createOscillator();
      source.type = l.tone;
      source.frequency.setValueAtTime(l.from * pitch, start);
      if (l.to && l.to !== l.from) source.frequency.exponentialRampToValueAtTime(l.to * pitch, end);
    }
    let node = source;
    if (l.filter) {
      const filter = ctx.createBiquadFilter();
      filter.type = l.filter.type;
      filter.Q.value = l.filter.q ?? 1;
      filter.frequency.setValueAtTime(l.filter.from, start);
      if (l.filter.to && l.filter.to !== l.filter.from) filter.frequency.exponentialRampToValueAtTime(l.filter.to, end);
      node.connect(filter);
      node = filter;
    }
    const envelope = ctx.createGain();
    const peak = Math.max(0.0002, (l.gain ?? 0.2) * gain);
    const attack = Math.min(l.attack ?? 0.004, l.dur * 0.5);
    envelope.gain.setValueAtTime(0.0001, start);
    envelope.gain.exponentialRampToValueAtTime(peak, start + attack);
    envelope.gain.exponentialRampToValueAtTime(0.0001, end);
    node.connect(envelope).connect(this.master);
    if (l.noise) source.start(start, Math.random() * 0.5);
    else source.start(start);
    source.stop(end + 0.02);
  }
}
