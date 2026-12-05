// Synthesised sound effects. Every sound is a recipe in data/sfx.json - tone and noise layers with
// envelopes and filter sweeps - so nothing ships as an audio file. Browsers only allow audio after
// a key or click, so the context is created on the first one.
//
// The mix (data/audio.json `mix`): master (sfx.json master trim x master slider) -> limiter ->
// speakers. Under master: `buses.effects` (these voices, creature cries), `buses.music` (fed through
// `musicDuck`, which dips under dialogue blips and big hits) and `buses.ambience`. Each settings
// slider moves only its own bus, mapped slider^curve so the travel is even in dB.
import recipes from '../../data/sfx.json';
import audio from '../../data/audio.json';

const MIX = audio.mix;
const SKIP_JITTER = new Set(MIX.jitter.skip);

/** Slider 0..1 -> gain. 0 is silence; the curve spreads the change evenly in dB. */
export const sliderGain = (v) => (v > 0 ? Math.pow(Math.min(1, v), MIX.sliderCurve) : 0);

/** Waveshaper curve: unity below clipKnee, then a tanh shoulder that never passes ceilingDb. */
function ceilingCurve({ ceilingDb, clipKnee }) {
  const n = 4096;
  const top = Math.pow(10, ceilingDb / 20);
  const room = top - clipKnee;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    const x = (i / (n - 1)) * 2 - 1;
    const m = Math.abs(x);
    curve[i] = Math.sign(x) * (m <= clipKnee ? m : clipKnee + room * Math.tanh((m - clipKnee) / room));
  }
  return curve;
}

export class Sfx {
  constructor() {
    this.ctx = null;
    this.levels = { master: 1, effects: 1, music: 1, ambience: 1 };
    this.duckUntil = 0;
    const unlock = () => this.unlock();
    window.addEventListener('keydown', unlock);
    window.addEventListener('pointerdown', unlock);
  }

  /** Slider values 0..1 from settings: { master, effects, music, ambience } (any subset). */
  setVolumes(levels) {
    Object.assign(this.levels, levels);
    if (this.ctx) this.applyLevels();
  }

  applyLevels() {
    const t = this.ctx.currentTime;
    const L = this.levels;
    this.master.gain.setTargetAtTime(recipes.master * sliderGain(L.master), t, 0.02);
    for (const k of ['effects', 'music', 'ambience']) this.buses[k].gain.setTargetAtTime(sliderGain(L[k]), t, 0.02);
  }

  unlock() {
    if (!this.ctx) {
      const Context = window.AudioContext || window.webkitAudioContext;
      if (!Context) return;
      const ctx = this.ctx = new Context();
      this.master = ctx.createGain();
      const lim = MIX.limiter;
      this.limiter = ctx.createDynamicsCompressor();
      this.limiter.threshold.value = lim.threshold;
      this.limiter.knee.value = lim.knee;
      this.limiter.ratio.value = lim.ratio;
      this.limiter.attack.value = lim.attack;
      this.limiter.release.value = lim.release;
      // The compressor catches peaks; its automatic make-up gain is trimmed back off, and a
      // waveshaper is the hard ceiling the compressor's overshoot cannot pass.
      this.trim = ctx.createGain();
      this.trim.gain.value = Math.pow(10, lim.makeupTrimDb / 20);
      this.ceiling = ctx.createWaveShaper();
      this.ceiling.curve = ceilingCurve(lim);
      this.master.connect(this.limiter).connect(this.trim).connect(this.ceiling).connect(ctx.destination);
      const bus = (to) => { const g = ctx.createGain(); g.connect(to); return g; };
      this.buses = { effects: bus(this.master), music: bus(this.master), ambience: bus(this.master) };
      this.musicDuck = bus(this.buses.music);
      this.applyLevels();
      const length = ctx.sampleRate;
      this.noise = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  /** Dips the music by `db` (negative) for `hold` s past `t0`, then lets it back up. */
  duck(db, t0) {
    const D = MIX.duck;
    const g = this.musicDuck.gain;
    const until = t0 + D.hold;
    g.cancelScheduledValues(t0);
    g.setTargetAtTime(Math.min(g.value, Math.pow(10, db / 20)), t0, D.attack / 3);
    g.setTargetAtTime(1, Math.max(until, this.duckUntil), D.release / 3);
    this.duckUntil = Math.max(until, this.duckUntil);
  }

  /** Plays a voice. `pitch` scales every frequency, `gain` every layer, `delay` is in seconds. */
  play(name, { pitch = 1, gain = 1, delay = 0 } = {}) {
    const voice = recipes.voices[name];
    if (!voice || !this.ctx || this.ctx.state !== 'running') return;
    const t0 = this.ctx.currentTime + delay;
    if (!SKIP_JITTER.has(name)) pitch *= 1 + (Math.random() * 2 - 1) * MIX.jitter.amount;
    const duck = MIX.duck.voices[name];
    if (duck) this.duck(duck, t0);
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
    node.connect(envelope).connect(this.buses.effects);
    if (l.noise) source.start(start, Math.random() * 0.5);
    else source.start(start);
    source.stop(end + 0.02);
  }
}
