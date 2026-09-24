// The soundscape (HANDOFF F2), all synthesised on the Sfx audio context - no audio files.
//
// Ambience: looping noise beds (wind, river, rain) whose gains follow the world each frame, plus
// scheduled one-shots (birdsong by day, crickets at night). Music: a generative player that walks
// E minor pentatonic over a per-mood chord loop - a soft pad, a plucked melody, and in battle a
// bass pulse and noise drums at a faster tempo; explore and battle buses crossfade. Footsteps by
// distance walked, their colour chosen by the ground under the feet. Creature calls: a sawtooth
// through two band-pass "formants", pitched by the creature's size.
import cfg from '../../data/audio.json';

const NOTE = (n) => 440 * Math.pow(2, (n - 69) / 12);   // MIDI -> Hz

export class Soundscape {
  constructor(sfx) {
    this.sfx = sfx;
    this.ready = false;
    this.mood = 'explore';
    this.nextBeat = 0;
    this.beat = 0;
    this.stride = 0;
    this.birdAt = 0;
    this.cricketAt = 0;
    this.volumes = { music: 1, ambience: 1 };
  }

  /** Builds the graph once the audio context exists (after the first key or click). */
  init() {
    const ctx = this.sfx.ctx;
    if (!ctx || this.ready) return;
    this.ready = true;
    const out = this.sfx.master;
    const gain = (v, to = out) => { const g = ctx.createGain(); g.gain.value = v; g.connect(to); return g; };
    this.ambBus = gain(cfg.ambience.volume);
    this.musicBus = gain(cfg.music.volume);
    this.buses = { explore: gain(1, this.musicBus), battle: gain(0, this.musicBus) };
    // A small feedback delay gives the music space without a convolver.
    const delay = ctx.createDelay(1);
    delay.delayTime.value = cfg.music.echo.time;
    const fb = gain(cfg.music.echo.feedback, delay);
    delay.connect(fb);
    delay.connect(this.musicBus);
    this.echo = gain(cfg.music.echo.send, delay);
    this.beds = {};
    for (const [name, b] of Object.entries(cfg.ambience.beds)) {
      const src = ctx.createBufferSource();
      src.buffer = this.sfx.noise;
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = b.filter;
      f.frequency.value = b.freq;
      f.Q.value = b.q;
      const g = gain(0, this.ambBus);
      src.connect(f).connect(g);
      src.start(0, Math.random());
      this.beds[name] = { g, f, base: b.freq };
    }
    this.nextBeat = ctx.currentTime + 0.2;
  }

  /** Per frame. `world`: { zone, night, rain, riverDistance, battle, walking, speed, surface }. */
  update(dt, world) {
    if (!this.ready) { this.init(); if (!this.ready) return; }
    const ctx = this.sfx.ctx;
    const now = ctx.currentTime;
    const A = cfg.ambience;
    const set = (g, v) => g.gain.setTargetAtTime(v, now, 0.4);
    const wobble = 0.7 + 0.3 * Math.sin(now * 0.37) * Math.sin(now * 0.13 + 1);
    const inBattle = world.battle;
    this.musicBus.gain.setTargetAtTime(cfg.music.volume * this.volumes.music, now, 0.1);
    this.ambBus.gain.setTargetAtTime(cfg.ambience.volume * this.volumes.ambience, now, 0.1);
    const hush = inBattle ? A.battleHush : 1;
    set(this.beds.wind.g, A.beds.wind.gain * wobble * (1 + world.rain * 0.6) * hush);
    this.beds.wind.f.frequency.setTargetAtTime(A.beds.wind.freq * (0.8 + wobble * 0.5), now, 0.5);
    const river = Math.max(0, 1 - world.riverDistance / A.riverReach);
    set(this.beds.river.g, A.beds.river.gain * river * river * hush);
    set(this.beds.rain.g, A.beds.rain.gain * world.rain);

    // One-shots: birds by day (not in rain), crickets at night.
    if (!inBattle && !world.night && world.rain < 0.3 && now > this.birdAt) {
      this.bird(now);
      this.birdAt = now + A.birds.gap[0] + Math.random() * (A.birds.gap[1] - A.birds.gap[0]);
    }
    if (!inBattle && world.night && now > this.cricketAt) {
      this.cricket(now);
      this.cricketAt = now + A.crickets.gap[0] + Math.random() * (A.crickets.gap[1] - A.crickets.gap[0]);
    }

    // Music: crossfade the mood, then schedule beats a little ahead of the clock.
    const mood = inBattle ? 'battle' : 'explore';
    if (mood !== this.mood) {
      this.mood = mood;
      for (const [k, g] of Object.entries(this.buses)) g.gain.setTargetAtTime(k === mood ? 1 : 0, now, cfg.music.crossfade / 3);
    }
    const M = cfg.music.moods[mood];
    const spb = 60 / M.tempo;
    while (this.nextBeat < now + 0.25) {
      this.playBeat(this.nextBeat, mood, spb, world);
      this.nextBeat += spb;
      this.beat += 1;
    }

    // Footsteps: one per stride of distance walked on the ground.
    if (world.walking && !inBattle) {
      this.stride += world.speed * dt;
      const len = world.speed > cfg.steps.runSpeed ? cfg.steps.runStride : cfg.steps.walkStride;
      if (this.stride >= len) { this.stride -= len; this.step(now, world.surface); }
    } else this.stride = 0;
  }

  playBeat(t, mood, spb, world) {
    const M = cfg.music.moods[mood];
    const bus = this.buses[mood];
    const bar = Math.floor(this.beat / 4);
    const inBar = this.beat % 4;
    const chord = M.chords[bar % M.chords.length];
    const root = cfg.music.root + (world.night ? cfg.music.nightShift : 0);
    if (inBar === 0) for (const n of chord) this.pad(t, NOTE(root + n), spb * 4, bus, M.pad);
    // Melody: a walk on the pentatonic, sometimes resting, landing on chord tones on the downbeat.
    const scale = cfg.music.scale;
    if (Math.random() < M.notes) {
      this.degree = Math.max(0, Math.min(scale.length * 2 - 1, (this.degree ?? 5) + [-2, -1, -1, 1, 1, 2][Math.floor(Math.random() * 6)]));
      const n = root + 12 + scale[this.degree % scale.length] + 12 * Math.floor(this.degree / scale.length);
      this.pluck(t + (Math.random() < M.swing ? spb / 2 : 0), NOTE(n), M.pluck, bus);
    }
    if (M.bass) this.pluck(t, NOTE(root - 12 + chord[0]), { ...M.bass, wave: 'triangle' }, bus);
    if (M.drums) {
      this.hit(t, inBar % 2 === 0 ? 'kick' : 'snare', bus);
      this.hit(t + spb / 2, 'hat', bus);
    }
  }

  pad(t, hz, dur, bus, P) {
    const ctx = this.sfx.ctx;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(P.gain, t + P.attack);
    g.gain.setTargetAtTime(0.0001, t + dur - 0.2, P.release / 3);
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = P.cutoff;
    g.connect(f).connect(bus);
    for (const detune of [-7, 7]) {
      const o = ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.value = hz;
      o.detune.value = detune;
      o.connect(g);
      o.start(t);
      o.stop(t + dur + P.release);
    }
  }

  pluck(t, hz, P, bus) {
    const ctx = this.sfx.ctx;
    const o = ctx.createOscillator();
    o.type = P.wave ?? 'sine';
    o.frequency.value = hz;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(P.gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + P.decay);
    o.connect(g).connect(bus);
    g.connect(this.echo);
    o.start(t);
    o.stop(t + P.decay + 0.05);
  }

  /** A short filtered noise burst (or a pitched thump), for drums and footsteps. */
  burst(t, { freq, q = 1, type = 'bandpass', gain, dur, thump = 0 }, to) {
    const ctx = this.sfx.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.sfx.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(to);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
    if (thump) {
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(thump, t);
      o.frequency.exponentialRampToValueAtTime(thump * 0.4, t + dur);
      const og = ctx.createGain();
      og.gain.setValueAtTime(gain * 1.5, t);
      og.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(og).connect(to);
      o.start(t);
      o.stop(t + dur + 0.02);
    }
  }

  hit(t, kind, bus) { this.burst(t, cfg.music.drums[kind], bus); }

  step(t, surface) { this.burst(t, cfg.steps.surfaces[surface] ?? cfg.steps.surfaces.grass, this.ambBus); }

  bird(t) {
    const B = cfg.ambience.birds;
    const ctx = this.sfx.ctx;
    const notes = 2 + Math.floor(Math.random() * 4);
    const base = B.pitch[0] + Math.random() * (B.pitch[1] - B.pitch[0]);
    for (let i = 0; i < notes; i += 1) {
      const s = t + i * (0.08 + Math.random() * 0.06);
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(base * (1 + Math.random() * 0.3), s);
      o.frequency.exponentialRampToValueAtTime(base * (1.3 + Math.random() * 0.5), s + 0.06);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, s);
      g.gain.exponentialRampToValueAtTime(B.gain, s + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, s + 0.07);
      o.connect(g).connect(this.ambBus);
      o.start(s);
      o.stop(s + 0.08);
    }
  }

  cricket(t) {
    const C = cfg.ambience.crickets;
    for (let i = 0; i < C.pulses; i += 1) this.burst(t + i * C.spacing, { freq: C.freq, q: 18, gain: C.gain, dur: 0.018 }, this.ambBus);
  }

  /** A creature's cry: sawtooth through two formants, pitched by body size (bigger = lower). */
  call(size = 1, mood = 'cry') {
    if (!this.ready) return;
    const ctx = this.sfx.ctx;
    const C = cfg.calls[mood];
    const t = ctx.currentTime;
    const hz = C.pitch / Math.max(0.4, size);
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(hz * C.bend[0], t);
    o.frequency.linearRampToValueAtTime(hz * C.bend[1], t + C.dur * 0.4);
    o.frequency.exponentialRampToValueAtTime(hz * C.bend[2], t + C.dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(C.gain, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, t + C.dur);
    g.connect(this.sfx.master);
    for (const [f, q] of C.formants) {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = f / Math.sqrt(Math.max(0.4, size));
      bp.Q.value = q;
      o.connect(bp).connect(g);
    }
    o.start(t);
    o.stop(t + C.dur + 0.05);
  }
}
