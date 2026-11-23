// How your creature's moves play in the live fight. OWNER: the moves agent (with data/live-moves.json).
//
// makeMoves(F) returns { step(act, dt), input(input, dt) }. The core calls step() every step while the creature has a
// commanded move (F.ally.act = { slot, mv, phase: 'approach', until: 0 }, set by F.order(slot));
// the behaviour moves F.ally.at, fires, and clears F.ally.act when it is done (the creature then
// returns to heel). Behaviours may throw zones at the foe with F.telegraph({ owner: 'ally',
// targets: ['foe'], ... }), open press windows with F.window(spec) (Resonance on your own hit),
// and use F.bond (0..F.bondMax) for the Bond gauge and Surge. The style of a move is F.style(mv)
// (live.json styles, keyed by moves.json `anim`; support moves have no power).
//
// 'basic' is the trial's original behaviour for every style, moved here unchanged, and the fallback
// for any style live-moves.json `behaviours` does not map. The styled behaviours (all tuning in
// live-moves.json `styles`):
//   lunge       a dash through the foe; a strip lane grows with it and hits on contact
//   slam        a circle around your creature, landing at the windup's end
//   spin        several small circles around the creature, one every `interval`
//   breath      a cone from the creature, aimed at the foe until it locks
//   projectile  a bolt that flies where the foe stood; a foe that moves aside is missed
//   rear-cast   a circle under the foe that follows it, locks, and lands after a delay
//   support     the buff, plus 'aura' / 'aura-end' events for the staging
// On top of them (never on 'basic'):
//   Resonance   each move opens ONE press window as its windup starts, centred on its landing; the
//               first Space after that is the press (later ones are ignored): near the landing it grades
//               perfect / good and makes the hit stronger (before the landing: the zone's scale; after
//               it: a bonus hit)
//   Bond        resonant hits (and landing at all) fill F.bond
//   Surge       input.surge with a full gauge spends it on the type's signature move
//   Chains      a command pressed soon after a landing hits harder
// Events: windup, hit and dodged (the core's, for zones), resonance, bond, surge, surge-empty,
// chain, fizzle (a zone of a move that was broken off), aura, aura-end, support.
import { dist, toward } from './util.js';
import { yawTo, contains } from './zones.js';

const BEHAVIOURS = {
  basic(F, act, dt) {
    const a = F.ally;
    const f = F.foe;
    const A = F.L.ally;
    const st = F.style(act.mv);
    if (act.phase === 'approach') {
      if (dist(a.at, f.at) > F.reach(st)) { a.at = toward(a.at, f.at, A.runSpeed * dt); return; }
      act.phase = 'windup';
      act.until = F.time + st.windup;
      F.emit({ type: 'windup', side: 'ally', id: act.mv.id, anim: act.mv.anim ?? null, impactIn: st.windup });
    }
    if (act.phase === 'windup' && F.time >= act.until) {
      a.cool[act.slot] = F.cooldown(act.mv);
      if (!act.mv.power) {
        const e = act.mv.effect ?? {};
        if (e.stat) a.buffs.push({ stat: e.stat, by: e.by, until: F.time + F.L.buff.seconds });
        F.emit({ type: 'support', side: 'ally', id: act.mv.id, stat: e.stat ?? null });
      } else if (dist(a.at, f.at) <= F.reach(st) + A.reachSlack) {
        for (let h = 0; h < (act.mv.hits || 1) && f.hp > 0; h += 1) {
          const r = F.hit(a, f, act.mv);
          F.emit({ type: 'hit', side: 'ally', id: act.mv.id, ...r, hp: f.hp, maxHp: f.maxHp });
        }
      } else F.emit({ type: 'miss', side: 'ally', id: act.mv.id });
      act.phase = 'recover';
      act.until = F.time + A.recover;
      if (f.hp <= 0) F.end('win');
    }
    if (act.phase === 'recover' && F.time >= act.until) a.act = null;
  },
};

/** A unit vector from p to q (falls back to +x when they coincide, so nothing goes NaN). */
const unit = (p, q) => { const d = dist(p, q); return d > 1e-6 ? { x: (q.x - p.x) / d, z: (q.z - p.z) / d } : { x: 1, z: 0 }; };

export function makeMoves(F) {
  const C = F.cfg.moves ?? {};
  const map = C.behaviours ?? {};
  const R = C.resonance;
  const S = {
    current: null,    // the act a styled behaviour is running (to notice F.cancel())
    lastLand: null,   // fight time of the last landing of one of your moves (chains)
    pending: null,    // a command pressed inside the chain window: { slot, t }
    chainN: 0,        // moves chained in a row
    surgeAt: null,    // a Surge paid for, waiting for the creature to be free
    surgeAct: null,   // ...and the act it will run
    auras: [],        // live support auras, for 'aura-end'
  };

  // ---- shared pieces of the styled behaviours ----

  /** Raises the gauge (never from Surge moves) and says so. */
  const addBond = (act, by, why) => {
    if (act.surge || !by) return;
    const before = F.bond;
    F.bond = Math.min(F.bondMax, F.bond + by);
    if (F.bond !== before) F.emit({ type: 'bond', side: 'ally', bond: F.bond, bondMax: F.bondMax, by: F.bond - before, why, full: F.bond >= F.bondMax });
  };

  const gradeOf = (off) => (off >= R.perfect[0] && off <= R.perfect[1] ? 'perfect' : off >= R.good[0] && off <= R.good[1] ? 'good' : 'off');

  /** The bonus hit(s) of a resonant press that came after the landing: worth scale - 1 of the hit. */
  const bonusHit = (z, grade) => {
    const take = (R.scale[grade] - 1) * z.scale;
    for (let h = 0; h < (z.move.hits || 1) && F.foe.hp > 0; h += 1) {
      const r = F.hit(F.ally, F.foe, z.move, take);
      F.emit({ type: 'hit', side: 'ally', id: z.move.id, zone: z.id, resonance: grade, bonus: true, ...r, hp: F.foe.hp, maxHp: F.foe.maxHp });
    }
    if (F.foe.hp <= 0) F.end('win');
  };

  /** Makes a zone that has not landed yet stronger by a press graded `grade`. */
  const strengthen = (z, grade) => { z.scale *= R.scale[grade]; z.resonance = grade; };

  /**
   * Opens the act's ONE Resonance window as its windup starts, around fight time `at` (the expected
   * landing; it moves to the real one once the move's first zone is thrown). The FIRST Space press
   * after the windup starts is the press (core: window `from`), graded by its offset from the landing
   * as expected at that moment; the window then closes and later presses are not given to it, so
   * Space spammed through a windup grades 'off'. A press before the first zone is thrown (a lunge's or
   * a bolt's windup) is kept and applied when it is thrown. A spin's press makes every tick stronger
   * (pressed before the first landing) or adds a bonus to the first tick (after it).
   */
  const openResonance = (act, at) => {
    const w = F.window({
      at, from: F.time, until: at + R.late, resonance: true, zone: null,
      onPress(off) {
        const grade = gradeOf(off);
        const z = act.resZone;
        F.emit({ type: 'resonance', side: 'ally', id: (z?.move ?? act.mv).id, zone: z?.id ?? null, grade, offset: +off.toFixed(3), before: !z || !z.done });
        if (grade === 'off') return;
        if (!z) { act.resGrade = grade; return; }
        if (!z.done) { act.resGrade = grade; for (const q of act.resZones) if (!q.done) strengthen(q, grade); return; }
        if (!z.landed) return; // it missed: nothing to make stronger
        bonusHit(z, grade);
        addBond(act, C.bond.fill[grade], grade);
      },
    });
    act.res = w;
    act.resZones = [];
    act.windows.push(w);
    return w;
  };

  /** Ties a thrown zone to the act's Resonance window; the act's first zone takes the window, expected at `at`. */
  const bindResonance = (act, z, at) => {
    const w = act.res;
    if (!w) return;
    act.resZones.push(z);
    // Pressed before this zone was thrown (in the windup, or before an earlier spin tick landed).
    if (act.resGrade && !act.resZone?.done) strengthen(z, act.resGrade);
    if (act.resZone) return;
    act.resZone = z;
    w.zone = z.id;
    if (w.done) return;
    w.at = at;
    w.until = at + R.late;
    z.window = w;
  };

  /** Throws one of your zones: owner ally at the foe, padded by bodies, scaled by the act (Surge, chain). */
  const throwZone = (act, spec, { held = true, windowAt = spec.impact } = {}) => {
    const z = F.telegraph({
      owner: 'ally', targets: ['foe'], pad: 'body', track: null, lockAt: spec.impact, move: act.mv, scale: act.scale, surge: !!act.surge, type: act.mv.type,
      ...spec,
      onResolve({ inside }) {
        if (z.fizzled) return;
        // The move has gone off even if the creature is held and never reaches its own fire step
        // (a zone thrown at the windup's start lands on time): it costs its cooldown, and a Surge
        // broken off after this is not refunded.
        if (!act.fired) { act.fired = true; fireCooldown(act); }
        z.landed = inside;
        if (z.window && !z.window.done) {
          if (inside) { z.window.at = F.time; z.window.until = F.time + R.late; } else z.window.done = true;
        }
        if (!inside) return;
        S.lastLand = F.time;
        if (!act.landed) { act.landed = true; addBond(act, C.bond.fill.landed, 'landed'); }
        if (z.resonance && z === act.resZone) addBond(act, C.bond.fill[z.resonance], z.resonance); // once per move, not per spin tick
        spec.onResolve?.({ inside });
      },
      onStep(zz, dt) {
        // A zone of a move that was broken off (a leap, a knockdown) never lands.
        if (act.held.includes(zz) && !alive(act)) { fizzle(zz); return; }
        spec.onStep?.(zz, dt);
      },
    });
    if (held) act.held.push(z);
    if (windowAt !== null) bindResonance(act, z, windowAt);
    return z;
  };

  const fizzle = (z) => {
    if (z.done) return;
    z.fizzled = true;
    z.targets = []; // the core may still resolve it this step: with no targets it does nothing
    z.done = true;
    if (z.window) z.window.done = true;
    F.emit({ type: 'fizzle', side: 'ally', id: z.move.id, zone: z.id });
  };

  const alive = (act) => act.finished || F.ally.act === act;

  /** The act's geometry multiplier (a Surge is bigger). */
  const size = (act) => (act.surge ? act.sig.size ?? 1 : 1);

  /** Range for this behaviour: its own `range` in live-moves.json, else the live.json style's, body-corrected like F.reach. */
  const reach = (P, st) => (P.range === undefined ? F.reach(st) : P.range + F.ally.rad + F.foe.rad - 2 * F.L.bodyRadius);

  const fireCooldown = (act) => { if (!act.surge) F.ally.cool[act.slot] = F.cooldown(act.mv); };

  const finish = (act) => { act.finished = true; if (F.ally.act === act) F.ally.act = null; S.current = null; };

  /** Runs to range, winds up (begin), fires at the windup's end (fire), runs its own phase (during), recovers. */
  function styled(kind) {
    return (act, dt) => {
      const a = F.ally;
      const f = F.foe;
      const A = F.L.ally;
      if (!act.kind) start(act, kind);
      const st = F.L.styles[act.styleName];
      const P = C.styles?.[kind] ?? {};
      const K = KINDS[kind];
      if (act.phase === 'approach') {
        if (dist(a.at, f.at) > reach(P, st)) { a.at = toward(a.at, f.at, A.runSpeed * dt); return; }
        act.phase = 'windup';
        act.until = F.time + st.windup;
        if (act.mv.power && R) openResonance(act, F.time + st.windup);
        const impactIn = K.begin?.(act, P, st) ?? st.windup;
        if (act.res && !act.resZone && !act.res.done) { act.res.at = F.time + impactIn; act.res.until = act.res.at + R.late; }
        F.emit({ type: 'windup', side: 'ally', id: act.mv.id, anim: act.mv.anim ?? null, style: kind, impactIn, surge: !!act.surge, chain: act.chain ?? 0 });
      }
      if (act.phase === 'windup' && F.time >= act.until) {
        if (!act.fired) { act.fired = true; fireCooldown(act); }
        act.phase = 'recover';
        act.until = F.time + A.recover;
        K.fire?.(act, P, st);
      }
      if (act.phase !== 'windup' && act.phase !== 'recover') K.during?.(act, P, dt);
      if (act.phase === 'recover' && F.time >= act.until) finish(act);
    };
  }

  /** First step of a styled act: Surge and chain bonuses. */
  function start(act, kind) {
    act.kind = kind;
    act.held = [];
    act.windows = [];
    act.styleName = act.surge ? act.sig.style : F.styleName(act.mv);
    act.scale = act.surge ? act.sig.scale ?? 1 : 1;
    S.current = act;
    if (act.surge) return;
    const ch = C.chain;
    if (ch && S.pending && S.pending.slot === act.slot && F.time - S.pending.t <= ch.startWithin) {
      S.chainN += 1;
      act.chain = S.chainN;
      const bonus = 1 + ch.step * Math.min(S.chainN, ch.max);
      act.scale *= bonus;
      F.emit({ type: 'chain', side: 'ally', id: act.mv.id, n: S.chainN, bonus });
    } else S.chainN = 0;
    S.pending = null;
  }

  // Each kind: begin (windup starts; returns impactIn), fire (windup ends), during (its own phase).
  const KINDS = {
    lunge: {
      begin(act, P, st) { return st.windup + Math.max(0, dist(F.ally.at, F.foe.at) - F.ally.rad - F.foe.rad) / P.dashSpeed; },
      fire(act, P) {
        const a = F.ally, f = F.foe;
        const u = unit(a.at, f.at);
        const total = Math.min(P.maxDash, dist(a.at, f.at) + a.rad + f.rad + P.passThrough);
        act.dash = { pos: { ...a.at }, u, left: total, travel: 0 };
        act.phase = 'dash';
        const contactIn = Math.max(0, dist(a.at, f.at) - a.rad - f.rad) / P.dashSpeed;
        const lane = throwZone(act, {
          shape: 'strip', x: a.at.x, z: a.at.z, dir: Math.atan2(u.x, u.z), length: 0, width: P.width * size(act),
          impact: F.time + total / P.dashSpeed + P.slack, hitOnContact: true,
          onStep(z, dt) {
            // The lane is as long as the dash so far (to the creature's front). A held dash pauses it.
            if (act.dashT !== F.time && act.phase === 'dash') { z.impact += dt; if (z.window && !z.window.done) { z.window.at += dt; z.window.until += dt; } }
            z.length = act.dash.travel + a.rad;
            if (z.window && !z.window.done && act.phase === 'dash') {
              const ahead = (f.at.x - z.x) * u.x + (f.at.z - z.z) * u.z - act.dash.travel - a.rad - f.rad;
              // Past the foe without touching it: the window closes (it would otherwise take every press).
              if (ahead <= 0 && !contains(z, f.at, f.rad)) z.window.done = true;
              else { z.window.at = F.time + Math.max(0, ahead) / P.dashSpeed; z.window.until = z.window.at + R.late; }
            }
          },
        }, { windowAt: F.time + contactIn });
        act.lane = lane;
      },
      during(act, P, dt) {
        if (act.phase !== 'dash') return;
        // The dash keeps its own position: the core pushes the creature out of the foe's body each
        // step, which would stop it at the near side; this way it comes out on the far side.
        const d = act.dash;
        const s = Math.min(d.left, P.dashSpeed * dt);
        d.pos = { x: d.pos.x + d.u.x * s, z: d.pos.z + d.u.z * s };
        d.left -= s;
        d.travel += s;
        act.dashT = F.time;
        F.ally.at = { ...d.pos };
        if (d.left <= 1e-6) { act.phase = 'recover'; act.until = F.time + F.L.ally.recover; }
      },
    },
    slam: {
      begin(act, P, st) {
        const a = F.ally;
        const impact = F.time + st.windup;
        throwZone(act, { shape: 'circle', x: a.at.x, z: a.at.z, r: P.radius * size(act), track: 'ally', lockAt: impact - P.lockBefore, impact });
        return st.windup;
      },
    },
    spin: {
      begin(act, P, st) { return st.windup + P.interval; },
      fire(act, P) {
        const n = P.ticksPerHit * (act.mv.hits || 1);
        const one = { ...act.mv, hits: 1 };
        for (let i = 1; i <= n; i += 1) {
          const impact = F.time + i * P.interval;
          throwZone(act, { shape: 'circle', x: F.ally.at.x, z: F.ally.at.z, r: P.radius * size(act), track: 'ally', lockAt: impact, impact, move: one, scale: act.scale * P.tickScale });
        }
        act.phase = 'spin';
        act.spinEnd = F.time + n * P.interval;
      },
      during(act, P, dt) {
        if (act.phase !== 'spin') return;
        const a = F.ally, f = F.foe;
        const stop = a.rad + f.rad + P.gap;
        const d = dist(a.at, f.at);
        if (d > stop) a.at = toward(a.at, f.at, Math.min(d - stop, P.drift * dt));
        if (F.time >= act.spinEnd) { act.phase = 'recover'; act.until = F.time + F.L.ally.recover; }
      },
    },
    breath: {
      begin(act, P, st) {
        const a = F.ally, f = F.foe;
        const impact = F.time + st.windup;
        throwZone(act, {
          shape: 'cone', x: a.at.x, z: a.at.z, r: P.length * size(act), angle: (P.angle * Math.PI) / 180, dir: yawTo(a.at, f.at),
          track: 'ally', lockAt: impact - P.lockBefore, impact,
          onStep(z) { if (!z.locked && dist(a.at, f.at) > 1e-6) z.dir = yawTo(a.at, f.at); },
        });
        return st.windup;
      },
    },
    projectile: {
      begin(act, P, st) { return st.windup + Math.max(0, dist(F.ally.at, F.foe.at) - F.ally.rad - F.foe.rad - P.radius) / P.speed; },
      fire(act, P) {
        const a = F.ally, f = F.foe;
        const u = unit(a.at, f.at);
        const r = P.radius * size(act);
        const arrive = (from) => Math.max(0, (f.at.x - from.x) * u.x + (f.at.z - from.z) * u.z - f.rad - r) / P.speed;
        const from = { x: a.at.x + u.x * a.rad, z: a.at.z + u.z * a.rad };
        throwZone(act, {
          shape: 'bolt', x: from.x, z: from.z, r, vx: u.x * P.speed, vz: u.z * P.speed, dir: Math.atan2(u.x, u.z),
          impact: F.time + P.maxFlight, hitOnContact: true,
          onStep(z) {
            // The Resonance moment follows the bolt: when it would reach the foe from where it is now.
            // Level with or past the foe without touching it: it missed, so the window closes.
            if (z.window && !z.window.done && !z.done) {
              const ahead = (f.at.x - z.x) * u.x + (f.at.z - z.z) * u.z - f.rad - z.r;
              if (ahead <= 0 && !contains(z, f.at, f.rad)) z.window.done = true;
              else { z.window.at = F.time + arrive(z); z.window.until = z.window.at + R.late; }
            }
          },
        }, { held: false, windowAt: F.time + arrive(from) });
      },
    },
    'rear-cast': {
      begin(act, P, st) {
        const f = F.foe;
        const impact = F.time + st.windup + P.delay;
        act.cast = throwZone(act, { shape: 'circle', x: f.at.x, z: f.at.z, r: P.radius * size(act), track: 'foe', lockAt: impact - P.lockBefore, impact });
        return st.windup + P.delay;
      },
      // Once cast it no longer depends on the creature: a leap after this does not undo it.
      fire(act) { act.held = act.held.filter((z) => z !== act.cast); act.releasedCast = act.cast; },
    },
    support: {
      fire(act) {
        const a = F.ally;
        const e = act.mv.effect ?? {};
        const until = F.time + F.L.buff.seconds;
        if (e.stat) a.buffs.push({ stat: e.stat, by: e.by, until });
        F.emit({ type: 'support', side: 'ally', id: act.mv.id, stat: e.stat ?? null });
        if (e.stat) { F.emit({ type: 'aura', side: 'ally', id: act.mv.id, stat: e.stat, by: e.by, seconds: F.L.buff.seconds, until }); S.auras.push({ stat: e.stat, id: act.mv.id, until }); }
      },
    },
  };
  // A zone in act.held fizzles if its act is broken off; the rear-cast leaves act.held once cast.
  const STYLED = Object.fromEntries(Object.keys(KINDS).map((k) => [k, styled(k)]));

  /** Notices a styled act that the core broke off (F.cancel: a leap, a knockdown) since last step. */
  const checkCancel = () => {
    const act = S.current;
    if (!act || alive(act)) return;
    S.current = null;
    for (const z of act.held) fizzle(z);
    if (act.res && !act.resZone) act.res.done = true; // broken off before anything was thrown
    if (act.surge && !act.fired && C.surge?.refundOnCancel) {
      F.bond = F.bondMax;
      F.emit({ type: 'bond', side: 'ally', bond: F.bond, bondMax: F.bondMax, by: F.bondMax, why: 'refund', full: true });
    }
  };

  /** The Surge act for the creature's type. */
  const surgeAct = () => {
    const sig = C.surge.types[F.ally.type] ?? C.surge.types.neutral;
    return { slot: -1, mv: F.move(sig.move), phase: 'approach', until: 0, surge: true, sig };
  };

  return {
    // Input this module reads itself: input.surge (fight time of a Surge press), input.command (for chains).
    input(input) {
      if (S.current) checkCancel();
      if (S.auras.length) {
        for (const au of S.auras) if (au.until <= F.time) F.emit({ type: 'aura-end', side: 'ally', id: au.id, stat: au.stat });
        S.auras = S.auras.filter((au) => au.until > F.time);
      }
      if (C.chain && input.command !== null && input.command !== undefined && S.lastLand !== null && F.time - S.lastLand <= C.chain.window) S.pending = { slot: input.command, t: F.time };
      if (C.surge && input.surge !== null && input.surge !== undefined) {
        const down = F.app.downUntil > F.time;
        if (F.bond < F.bondMax || down || S.surgeAt !== null || F.ally.act?.surge) F.emit({ type: 'surge-empty', side: 'ally', bond: F.bond, bondMax: F.bondMax, reason: down ? 'down' : F.bond < F.bondMax ? 'bond' : 'busy' });
        else {
          F.bond = 0;
          S.surgeAt = F.time;
          const act = surgeAct();
          F.emit({ type: 'surge', side: 'ally', id: act.mv.id, name: act.mv.name, moveType: act.mv.type, bond: F.bond });
          F.emit({ type: 'bond', side: 'ally', bond: 0, bondMax: F.bondMax, by: -F.bondMax, why: 'surge', full: false });
          S.surgeAct = act;
        }
      }
      // A paid Surge starts as soon as the creature is free; it replaces a move still running in.
      if (S.surgeAt !== null && F.app.downUntil <= F.time) {
        const cur = F.ally.act;
        if (!cur || cur.phase === 'approach') {
          // Tracked from now: a leap before its first step must still refund it.
          S.current = S.surgeAct;
          S.surgeAct.held = [];
          S.surgeAct.windows = [];
          F.ally.act = S.surgeAct;
          S.surgeAt = null;
          S.surgeAct = null;
        }
      }
    },
    step(act, dt) {
      // live-moves.json behaviours { styleName: behaviourName }; the style name is F.styleName(mv) (a Surge: its sig.style).
      const style = act.surge ? act.sig.style : F.styleName(act.mv);
      const name = map[style] ?? (act.surge ? style : 'basic');
      if (STYLED[name]) STYLED[name](act, dt);
      else (BEHAVIOURS[name] ?? BEHAVIOURS.basic)(F, act, dt);
    },
  };
}
