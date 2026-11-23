// Procedural whole-body poses for the live fight: windup tells, releases, hit reactions and state
// tells, layered by the staging on each fighter's GROUP over whatever clip plays (the live-fight
// cousin of arena.js perform() + moveanim.json). Pure: no three.js, no clock of its own, runs in
// Node. All tuning: data/live-poses.json. Test: node scripts/test-live-poses.mjs.
//
//   const poses = makePoses(livePosesJson);           one per fight
//   poses.size('ally', heightMetres);                 amplitudes scale with the body
//   poses.event('ally', e, t); poses.event('foe', e, t);   EVERY fight event, to BOTH sides: each
//                                                     side picks what concerns it (the core's
//                                                     e.side is the actor, not who reacts)
//   const out = makeOut();                            once per side (see makeOut)
//   poses.sample('foe', t, out)                       -> out { lift, pitch, roll, yaw, squash, stretch, fwd, side }
//
// Model: each side keeps a short list of pose instances. A windup instance is keyed to its release
// (keys before 0 are shares of the windup, after 0 seconds); every other instance is keyed from
// its start. Instances add (offsets) and multiply (scales); the sum is clamped to limits.max. A
// pose that replaces one still playing never pops: the old one freezes where it is and fades out
// over `blend` while the new one starts from rest (or fades in, when it starts mid-pose: a bolt's
// release re-timed by 'launch'). Every curve ends at rest, and a finished instance is dropped, so
// a side with nothing playing samples exactly 0 / 1.

const CH = ['lift', 'pitch', 'roll', 'yaw', 'squash', 'stretch', 'fwd', 'side'];
const LIFT = 0, PITCH = 1, ROLL = 2, YAW = 3, SQUASH = 4, STRETCH = 5, FWD = 6, SIDE = 7;
const METRE = [true, false, false, false, false, false, true, true];
const SCALE = [false, false, false, false, true, true, false, false];
const TAU = Math.PI * 2;
// Eases are codes, not functions: a call through a table of four functions goes megamorphic, and
// every double it passes or returns is then boxed (an allocation per channel per frame).
const EASE = { linear: 0, in: 1, out: 2, inOut: 3 };
const smooth = (u) => u * u * (3 - 2 * u);

// Compiled data is typed arrays and classes whose number fields start as non-integer doubles: JSON
// gives arrays of mixed element kinds and objects whose fields are sometimes integers, sometimes
// not, and every such variant is a separate shape - sample() then goes polymorphic, stops
// inlining and boxes doubles (measured: 30-140 bytes a call after a few fights).
class Channel {
  constructor(name, spec, defEase, where) {
    const keys = Array.isArray(spec) ? spec : spec.keys;
    this.ch = CH.indexOf(name);
    const base = SCALE[this.ch] ? 1 : 0;
    this.x = Float64Array.from(keys, (k) => k[0]);
    this.v = Float64Array.from(keys, (k) => k[1] - base);
    this.e = Uint8Array.from(keys, (k) => {
      const f = EASE[k[2] ?? defEase];
      if (f === undefined) throw new Error(`live-poses: unknown ease '${k[2]}' in ${where}.${name}`);
      return f;
    });
    this.hz = 0.5;
    this.hz = Array.isArray(spec) ? 0 : spec.hz ?? 0;
  }
}

class Pose {
  constructor(name, P, defEase, kind) {
    this.name = name;
    this.windup = kind === 'windup';
    this.chans = CH.filter((c) => P[c]).map((c) => new Channel(c, P[c], defEase, name));
    this.end = 0.5; this.lead = 0.5; this.snap0 = 0.5; this.snap1 = 0.5;
    this.holdDefault = 0.5; this.holdMax = 0.5; this.holdOut = 0.5;
    this.end = Math.max(0, ...this.chans.map((k) => k.x[k.x.length - 1]));
    this.hasYaw = this.chans.some((k) => k.ch === YAW);
    this.lead = P.lead ?? 0;
    this.snap = !!P.snap;
    this.snap0 = P.snap?.[0] ?? 0; this.snap1 = P.snap?.[1] ?? 0;
    this.hold = !!P.hold;
    this.holdDefault = P.hold?.default ?? 0; this.holdMax = P.hold?.max ?? 0; this.holdOut = P.hold?.out ?? 0;
    this.holdSeconds = P.hold?.useSeconds !== false;
    this.releaseOn = P.releaseOn ?? '';
  }
}

const compileAll = (table, defEase, kind) => Object.fromEntries(Object.entries(table ?? {}).filter(([k]) => !k.startsWith('_')).map(([k, P]) => [k, new Pose(k, P, defEase, kind)]));

// Instance helpers for EVENT time live at module level. sample() inlines its own copies by hand:
// once it has seen a few fights the JIT stops inlining its calls, and every double that crosses
// a call that was not inlined (argument or return value) is boxed - measured 30-140 bytes a call.

/** Fading out (or releasing from its hold) at t. */
const fadingAt = (I, t) => I.fadeAt !== Infinity || I.holdUntil <= t;

/** The weight of I at t (0 = gone), fades and fade-in included (sample() has the same inline). */
function weightAt(I, t) {
  let fadeAt = I.fadeAt, dur = I.fadeDur, w0 = I.w0;
  if (I.holdUntil < fadeAt) { fadeAt = I.holdUntil; dur = I.pose.holdOut; w0 = 1; }
  let w = 1;
  if (t >= fadeAt) {
    const u = (t - fadeAt) / dur;
    if (u >= 1) return 0;
    w = w0 * (1 - smooth(u));
  }
  if (I.inDur > 0 && t < I.inAt + I.inDur) w *= smooth(Math.max(0, (t - I.inAt) / I.inDur));
  return w;
}

/** The time I's own clock is frozen at (a fade or a hold's release stops it), else t. */
const clock = (I, t) => Math.min(t, I.frozen, I.holdUntil);

/** A playing pose. Every number field starts as a non-integer double so V8 stores them unboxed
 * from the first write: fields that begin as small integers and later take doubles change the
 * object's shape mid-fight, and sample() then goes polymorphic and boxes (measured: 33 bytes a call). */
class Inst {
  constructor(pose) {
    this.pose = pose;
    this.t0 = 0.5; this.rel = 0.5; this.W = 0.5; this.amp = 0.5;
    this.fadeAt = 0.5; this.fadeDur = 0.5; this.w0 = 0.5; this.frozen = 0.5;
    this.inAt = 0.5; this.inDur = 0.5; this.holdUntil = 0.5;
  }
}

/** A sample() result. A class, not an object literal: a literal shares its shape tree with every
 * other literal whose first key is 'lift', and one of those holding a string (or a field that began
 * as a small integer) makes V8 box every double written here - an allocation per field per frame. */
class PoseOut {
  constructor() {
    this.lift = 0.5; this.pitch = 0.5; this.roll = 0.5; this.yaw = 0.5;
    this.squash = 0.5; this.stretch = 0.5; this.fwd = 0.5; this.side = 0.5;
    this.lift = this.pitch = this.roll = this.yaw = this.fwd = this.side = 0;
    this.squash = this.stretch = 1;
  }
}

/** A sample() target, at rest. Make one per side and reuse it every frame. */
export function makeOut() { return new PoseOut(); }

export function makePoses(cfg) {
  const D = cfg.defaultEase ?? 'inOut';
  const foeW = compileAll(cfg.foe.windups, D, 'windup');
  const allyW = compileAll(cfg.ally.windups, D, 'windup');
  const R = compileAll(cfg.reactions, D, 'react');
  const T = compileAll(cfg.tells, D, 'react');
  const L = cfg.limits.max;
  const lo = Float64Array.from(CH, (c) => L[c]?.[0] ?? -Infinity);
  const hi = Float64Array.from(CH, (c) => L[c]?.[1] ?? Infinity);
  const H = cfg.hit;

  const makeSide = () => ({ list: [], acc: new Float64Array(CH.length), height: cfg.size.default, unit: unitOf(cfg.size.default) });
  function unitOf(m) { const S = cfg.size; return S.ref * Math.pow(Math.max(1e-3, m) / S.ref, S.exp); }
  const sides = { ally: makeSide(), foe: makeSide() };

  // ---- instances ----
  // { pose, t0, rel (windup release), W (windup share length), amp,
  //   fadeAt, fadeDur, w0 (weight the fade starts from), frozen (the pose's clock stops here),
  //   inAt, inDur (fade-in), holdUntil (a held pose starts releasing here) }


  /** Freezes I where it is at t and fades it out over dur from its current weight (never lengthens a fade already running). */
  function fadeOut(I, t, dur) {
    if (I.holdUntil <= t) { I.fadeAt = I.holdUntil; I.fadeDur = I.pose.holdOut; I.w0 = 1; I.frozen = I.holdUntil; I.holdUntil = Infinity; }
    if (I.fadeAt <= t && I.fadeAt + I.fadeDur <= t + dur) return;
    const w = weightAt(I, t);
    I.frozen = Math.min(I.frozen, t);
    I.holdUntil = Infinity;
    I.w0 = w;
    I.fadeAt = t;
    I.fadeDur = dur;
    I.inDur = 0;
  }

  function add(S, pose, t, o = {}) {
    const I = new Inst(pose);
    I.t0 = t; I.rel = o.rel ?? t; I.W = o.W ?? 1; I.amp = o.amp ?? 1;
    I.fadeAt = Infinity; I.fadeDur = 1; I.w0 = 1; I.frozen = Infinity;
    I.inAt = o.inAt ?? t; I.inDur = o.inDur ?? 0; I.holdUntil = o.holdUntil ?? Infinity;
    S.list.push(I);
    return I;
  }

  /** A reaction or tell: the same pose again within dedupe is ignored, a held one is extended, else it crossfades. */
  function trigger(S, pose, t, amp = 1, holdFor = null) {
    if (!pose) return;
    for (const I of S.list) {
      if (I.pose !== pose || fadingAt(I, t)) continue;
      if (pose.hold && holdFor !== null) { I.holdUntil = Math.max(I.holdUntil, t + holdFor); return; }
      if (t - I.t0 < cfg.dedupe) { I.amp = Math.max(I.amp, amp); return; }
      fadeOut(I, t, cfg.blend);
    }
    add(S, pose, t, { amp, holdUntil: holdFor === null ? Infinity : t + holdFor });
  }

  function windup(S, pose, e, t, amp) {
    if (!pose) return;
    for (const I of S.list) if (I.pose.windup && I.fadeAt === Infinity) fadeOut(I, t, cfg.blend);
    const impactIn = Math.max(0, Number.isFinite(e.impactIn) ? e.impactIn : 0);
    const lead = Number.isFinite(e.releaseIn) ? Math.max(0, impactIn - e.releaseIn) : Math.min(pose.lead, impactIn * cfg.windup.leadMaxShare);
    const toRel = Math.max(0, impactIn - lead);
    // A windup with almost no time left fades in rather than starting mid-coil.
    // A short one coils less (windup.fullAt).
    add(S, pose, t, { rel: t + toRel, W: Math.max(1e-3, Math.min(toRel, cfg.windup.max)), amp: amp * Math.min(1, Math.max(toRel, cfg.blend) / cfg.windup.fullAt), inDur: toRel < cfg.blend ? cfg.blend : 0 });
  }

  /** A bolt left: a windup still coiling with releaseOn 'launch' crossfades into the same pose released now. */
  function relaunch(S, t) {
    const live = S.list.filter((I) => I.pose.windup && I.pose.releaseOn === 'launch' && I.fadeAt === Infinity && I.rel > t);
    for (const I of live) {
      fadeOut(I, t, cfg.blend);
      const N = add(S, I.pose, t, { rel: t, W: I.W, amp: I.amp, inAt: t, inDur: cfg.blend });
      N.t0 = I.t0; // shakes keep their phase
    }
  }

  /** Fades every pose of the side (windupsOnly: only its windups). */
  function fadeAll(S, t, dur, windupsOnly) { for (const I of S.list) if (!windupsOnly || I.pose.windup) fadeOut(I, t, dur); }

  function hitScale(e) {
    let k = 1;
    if (e.crit) k *= H.crit;
    if (e.multiplier > 1) k *= H.super;
    if (e.multiplier < 1) k *= H.resisted;
    if (e.grade === 'perfect') k *= H.parried;
    else if (e.grade === 'resonant') k *= H.guarded;
    if (e.bonus) k *= H.bonus;
    return Math.min(H.max, k);
  }

  function tell(S, name, e, t) {
    const pose = T[name] ?? (name === 'stagger' ? R.stagger : null);
    if (!pose) return;
    trigger(S, pose, t, 1, pose.hold ? Math.min(pose.holdMax, Math.max(0, pose.holdSeconds && Number.isFinite(e.seconds) ? e.seconds : pose.holdDefault)) : null);
  }

  function foeTell(e) {
    const F = cfg.foe;
    const pick = [e.tell, F.tellByAttack?.[e.attack], F.tellByShape?.[e.shape], F.tellByAnim?.[e.anim]].find((n) => n && foeW[n]);
    return foeW[pick ?? F.defaultTell];
  }

  const isSide = (e, side, dflt) => (e.side ?? dflt) === side;

  return {
    /** The body's height in metres (the staging: creatureExtent x spec.scale x group scale). */
    size(side, metres) {
      const S = sides[side];
      if (!S || !(metres > 0)) return;
      S.height = metres;
      S.unit = unitOf(metres);
    },

    /** One fight event; call it for both sides with every event, t = the pose clock. */
    event(side, e, t) {
      const S = sides[side];
      if (!S || !e) return;
      switch (e.type) {
        case 'windup':
          if (e.side !== side) return;
          if (side === 'foe') windup(S, foeTell(e), e, t, 1);
          else windup(S, allyW[e.style ?? e.anim] ?? allyW[cfg.ally.defaultStyle], e, t, e.surge ? cfg.ally.surgeScale : 1);
          return;
        case 'launch': if (isSide(e, side, 'foe')) relaunch(S, t); return;
        case 'hit': if ((e.side === 'ally' ? 'foe' : 'ally') === side) trigger(S, R.hit, t, hitScale(e)); return;
        case 'counter': trigger(S, side === 'foe' ? R.counter : R.riposte, t); return;
        case 'tell': if (isSide(e, side, 'foe')) tell(S, e.tell, e, t); return;
        case 'stagger': case 'enrage': case 'guard': case 'flee': if (isSide(e, side, 'foe')) tell(S, e.type, e, t); return;
        case 'leap': case 'bark': case 'surge': if (isSide(e, side, 'ally')) trigger(S, R[e.type], t); return;
        case 'fizzle': case 'break-off': if (isSide(e, side, 'ally')) fadeAll(S, t, cfg.snapBack, true); return;
        case 'end': fadeAll(S, t, cfg.endFade, false); return;
        default:
      }
    },

    /** Fills `out` with the side's summed pose at t (no allocation) and returns it. */
    sample(side, t, out) {
      const S = sides[side];
      const acc = S.acc;
      const yawFade = cfg.yawFade;
      acc.fill(0);
      acc[SQUASH] = 1;
      acc[STRETCH] = 1;
      const list = S.list;
      let n = 0;
      for (let i = 0; i < list.length; i += 1) {
        const I = list[i];
        // Weights (weightAt, inlined): a hold releases into a fade of hold.out. Yaw fades over at
        // least yawFade: a turn broken off mid-spin relaxes the short way at a readable speed.
        let fadeAt = I.fadeAt, dur = I.fadeDur, w0 = I.w0;
        if (I.holdUntil < fadeAt) { fadeAt = I.holdUntil; dur = I.pose.holdOut; w0 = 1; }
        let fin = 1;
        if (I.inDur > 0 && t < I.inAt + I.inDur) { const q = t <= I.inAt ? 0 : (t - I.inAt) / I.inDur; fin = q * q * (3 - 2 * q); }
        let w = fin, wy = I.pose.hasYaw ? fin : 0;
        if (t >= fadeAt) {
          const u = (t - fadeAt) / dur;
          w = u >= 1 ? 0 : w0 * (1 - u * u * (3 - 2 * u)) * fin;
          if (wy > 0) {
            const uy = (t - fadeAt) / (dur < yawFade ? yawFade : dur);
            wy = uy >= 1 ? 0 : w0 * (1 - uy * uy * (3 - 2 * uy)) * fin;
          }
          if (w <= 0 && wy <= 0) continue;
        }
        // The pose's own clock (frozen by a fade or a hold's release) and its key time.
        const tt = Math.min(t, I.frozen, I.holdUntil);
        const x = I.pose.windup ? (tt < I.rel ? (tt - I.rel) / I.W : tt - I.rel) : tt - I.t0;
        if (!I.pose.hold && x >= I.pose.end) continue;
        list[n++] = I;
        const osc = tt - I.t0;
        const chans = I.pose.chans;
        for (let c = 0; c < chans.length; c += 1) {
          const k = chans[c];
          // The channel at key time x (clamped to its first / last key), eased, times its shake.
          const X = k.x, V = k.v, nk = X.length;
          let v;
          if (x <= X[0]) v = V[0];
          else if (x >= X[nk - 1]) v = V[nk - 1];
          else {
            let j = 0;
            while (x > X[j + 1]) j += 1;
            const u = (x - X[j]) / (X[j + 1] - X[j]);
            const e = k.e[j];
            v = V[j] + (V[j + 1] - V[j]) * (e === 0 ? u : e === 1 ? u * u : e === 2 ? 1 - (1 - u) * (1 - u) : u * u * (3 - 2 * u));
          }
          if (k.hz !== 0) v *= Math.sin(TAU * k.hz * osc);
          const ch = k.ch;
          // Yaw is never amplified (a full turn must stay a full turn); a fading one is wrapped
          // first so it relaxes the short way instead of unwinding whole turns.
          if (ch === YAW) acc[YAW] += wy * (wy < 1 ? v - TAU * Math.round(v / TAU) : v);
          else if (SCALE[ch]) acc[ch] *= 1 + w * I.amp * v;
          else acc[ch] += w * I.amp * v;
        }
      }
      if (list.length !== n) list.length = n;
      const u = S.unit;
      for (let c = 0; c < CH.length; c += 1) {
        let v = acc[c];
        if (v < lo[c]) v = lo[c];
        else if (v > hi[c]) v = hi[c];
        if (METRE[c]) v *= u;
        acc[c] = v;
      }
      out.lift = acc[LIFT];
      out.pitch = acc[PITCH];
      out.roll = acc[ROLL];
      out.yaw = acc[YAW] - TAU * Math.round(acc[YAW] / TAU);
      out.squash = acc[SQUASH];
      out.stretch = acc[STRETCH];
      out.fwd = acc[FWD];
      out.side = acc[SIDE];
      return out;
    },

    /** True while any pose of the side is inside its deliberate release window (the test exempts those frames). */
    snapping(side, t) {
      for (const I of sides[side].list) {
        if (!I.pose.snap) continue;
        // On the pose's own clock: a pose frozen before its release never reaches it.
        const x = I.pose.windup ? clock(I, t) - I.rel : clock(I, t) - I.t0;
        if (x >= I.pose.snap0 && x <= I.pose.snap1) return true;
      }
      return false;
    },

    /** How many poses the side is playing (for checks). */
    count(side) { return sides[side].list.length; },

    /** Body unit in metres for the side (for checks). */
    unit(side) { return sides[side].unit; },
  };
}
