// Foe brains for the live fight. OWNER: the foe-brains agent (with will.js, data/live-foes.json).
//
// makeBrain(F) picks a brain by the foe's temperament (F.foe.temperament, from spawns.json:
// skittish, shy, curious, territorial, aggressive, docile, playful) through
// F.cfg.foes.archetypes { temperament: brainName }; anything unmapped plays 'basic'.
//
// A brain is { step(dt) } and drives the foe completely: it moves F.foe.at, picks moves, and
// throws attacks with F.telegraph(spec) (see live.js telegraph() for the zone spec). The core
// then tracks, locks and resolves every zone, applies damage, parries and counters, and calls the
// zone's onResolve({ inside, grade }) unless the fight ended. Brains keep their own state on F.foe.ai.
// F.foe.ai starts as { state: 'rest', until: live.foeAi.openRest, back: 0 }.
//
// 'basic' is the trial's original foe, moved here unchanged: the sim reproduces its numbers exactly.
// 'brawler', 'skirmisher' and 'bulwark' are the three archetypes (live-foes.json), see archetype() below.
import { dist, toward, between } from './util.js';
import { yawTo } from './zones.js';

// The three archetypes (data/live-foes.json brawler / skirmisher / bulwark) share one state machine;
// the data decides what each throws and how it moves. ai.state is one of:
//   rest      between strings (the brawler steps back, the skirmisher repositions, the bulwark stands)
//   choose    picks a string of attacks (or, for a skirmisher at low HP, runs for it)
//   approach  closes to the next attack's reach (or into its `from` band)
//   backoff   a brawler making room for a charge
//   windup    an attack's zone is out; the foe stands still until it lands
//   charge    a brawler dashing down its lane after the impact
//   recover   after an attack: a short pause, then the next attack of the string or rest
//   retreat   a skirmisher pulling out after a dart
//   stagger   after a perfect parry
//   guard     a bulwark planted with its guard up
//   flee      a skirmisher running for it; F.end('escaped') when it gets away
// Every zone on your creature locks at least live.foeAi.lockBefore s before it can land, so the
// core's hold/leap rule always leaves an answer; one zone on your creature at a time, and the next
// of a string locks only after the last resolved.
const MOBILE = ['rest', 'approach', 'backoff', 'retreat'];

function archetype(F, kind) {
  const C = F.cfg.foes.common;
  const A = F.cfg.foes[kind];
  const FA = F.L.foeAi;
  const f = F.foe;
  const a = F.ally;
  const ai = f.ai;
  Object.assign(ai, { read: [], reading: false, seen: {}, queue: [], enraged: false, side: null });
  const base = FA.damageVs?.[a.m.speciesId] ?? FA.damage;
  // Unparryable zones stay small enough that one leap clears them.
  const cap = F.L.ally.leapDistance - a.rad - C.escapeMargin;
  const kit = f.kit.map((id) => F.move(id));
  const pool = kit.some((m) => m.power > 0) ? kit.filter((m) => m.power > 0) : kit;
  const strength = (m) => (m.power || 0) * (m.hits || 1);

  /** The kit move that supplies an attack's type and power: strong, weak, or ranged (else weak). */
  const pick = (how) => {
    if (how === 'ranged') { const r = pool.find((m) => C.rangedStyles.includes(F.styleName(m))); if (r) return r; }
    return pool.reduce((b, m) => ((how === 'strong' ? strength(m) > strength(b) : strength(m) < strength(b)) ? m : b));
  };
  const share = () => f.hp / f.maxHp;
  /** Keeps a point within leashShare x leash of the fight centre. */
  const keep = (p) => {
    const R = F.L.leash * C.leashShare;
    const d = dist(p, F.centre);
    return d <= R ? p : { x: F.centre.x + ((p.x - F.centre.x) * R) / d, z: F.centre.z + ((p.z - F.centre.z) * R) / d };
  };
  const go = (target, speed, dt) => { f.at = keep(toward(f.at, target, speed * dt)); };
  const away = (from, speed, dt) => {
    const d = dist(f.at, from);
    const ux = d > 1e-4 ? (f.at.x - from.x) / d : 1, uz = d > 1e-4 ? (f.at.z - from.z) / d : 0;
    f.at = keep({ x: f.at.x + ux * speed * dt, z: f.at.z + uz * speed * dt });
  };
  // Your creature mid-hit (past running in): a foe that drifted then would make every hit whiff.
  const allyBusy = () => !!a.act && a.act.phase !== 'approach';

  // Distances in the data are centre to centre for two live.bodyRadius bodies (like live.json
  // ranges, F.reach); gap() is the distance the data means, and a bigger foe's own areas grow with it.
  const off = a.rad + f.rad - 2 * F.L.bodyRadius;
  const gap = () => dist(f.at, a.at) - off;
  const bigger = f.rad - F.L.bodyRadius;
  const fits = (atk, d) => (atk.reach === undefined || d <= atk.reach + (A.approachSlack ?? Infinity)) && (atk.from === undefined || d >= atk.from[0]);

  function choose() {
    if (A.escape && !ai.escapeRolled && share() <= A.escape.below) {
      ai.escapeRolled = true;
      if (F.rng() < A.escape.chance) { ai.state = 'flee'; ai.fleeLeft = A.escape.seconds; F.emit({ type: 'flee', side: 'foe' }); return; }
    }
    const d = gap();
    const all = A.strings.filter((s) => !s.enraged || ai.enraged);
    const ok = all.filter((s) => fits(A.attacks[s.attacks[0]], d));
    const list = ok.length ? ok : all;
    let roll = F.rng() * list.reduce((s, x) => s + x.weight, 0);
    let s = list.find((x) => (roll -= x.weight) <= 0) ?? list[list.length - 1];
    ai.queue = [...s.attacks];
    next();
  }

  function next() {
    const name = ai.queue.shift();
    ai.atk = { name, ...A.attacks[name] };
    ai.mv = pick(ai.atk.pick);
    ai.backoffUntil = F.time + (A.backoff?.maxTime ?? 0);
    ai.state = 'approach';
  }

  /** Gets into place for the attack, then throws it. */
  function position(dt) {
    const atk = ai.atk;
    const d = gap();
    if (atk.reach !== undefined && d > atk.reach) { ai.state = 'approach'; go(a.at, atk.dart ? A.dartSpeed : A.speed, dt); return; }
    if (atk.from) {
      if (d > atk.from[1]) { ai.state = 'approach'; go(a.at, A.speed, dt); return; }
      if (d < atk.from[0] && A.backoff && F.time < ai.backoffUntil) { ai.state = 'backoff'; away(a.at, A.backoff.speed, dt); return; }
    }
    windup();
  }

  /** The longest lane from p along yaw dir that keeps its end inside the foe's leash. */
  function laneRoom(p, dir) {
    const R = F.L.leash * C.leashShare;
    const ux = Math.sin(dir), uz = Math.cos(dir);
    const ox = p.x - F.centre.x, oz = p.z - F.centre.z;
    const b = ox * ux + oz * uz;
    const q = b * b - (ox * ox + oz * oz - R * R);
    return q > 0 ? Math.max(0, -b + Math.sqrt(q)) : 0;
  }

  function windup() {
    const atk = ai.atk;
    const mv = ai.mv;
    const g = ai.reading ? C.read.grow : 1;
    // The core locks on the first step at or after lockAt, so lockSlack keeps the lead >= lockBefore.
    const tl = Math.max(between(atk.telegraph[0], atk.telegraph[1], F.rng) * (ai.enraged ? C.enrage.telegraph : 1), FA.lockBefore + C.lockSlack + C.minTrack);
    const impact = F.time + tl;
    const lockAt = impact - FA.lockBefore - C.lockSlack;
    let z = null;
    const spec = {
      owner: 'foe', targets: atk.apprentice ? ['ally', 'apprentice'] : ['ally'], impact, lockAt, parryable: !!atk.parryable,
      // pad: a ring that sits ON your creature hits it when its centre is inside (as the basic
      // brain's, and as drawn); areas it must get its body out of (around the foe, cones, lanes,
      // bolts) hit when the body touches them. Always a number, not 'body': the core tests the
      // apprentice with the same pad.
      move: mv, scale: base * atk.mult, mult: atk.mult, attack: atk.name, pad: atk.shape === 'circle' && atk.at === 'ally' ? 0 : a.rad, track: null,
      onResolve: (o) => resolved(z, o),
    };
    const aim = (zone) => { zone.x = f.at.x; zone.z = f.at.z; zone.dir = yawTo(f.at, a.at); };
    if (atk.shape === 'circle') {
      const on = atk.at === 'ally' ? a.at : f.at;
      Object.assign(spec, { shape: 'circle', x: on.x, z: on.z, r: atk.r * g + (atk.at === 'self' ? bigger : 0), track: atk.at === 'ally' ? 'ally' : null });
    } else if (atk.shape === 'cone') {
      Object.assign(spec, { shape: 'cone', x: f.at.x, z: f.at.z, r: atk.r * g + bigger, angle: (atk.angle * Math.PI) / 180, dir: yawTo(f.at, a.at), onStep: (zone) => { if (!zone.locked) aim(zone); } });
    } else if (atk.shape === 'strip') {
      const width = Math.min(atk.width * g, 2 * cap);
      const lane = (zone) => { aim(zone); zone.length = Math.min(dist(f.at, a.at) + atk.overshoot, laneRoom(f.at, zone.dir)); };
      // r: the lane's half width, for readers that only know circles (HUD ring, sim bots).
      Object.assign(spec, { shape: 'strip', x: f.at.x, z: f.at.z, width, r: width / 2, dir: 0, length: 0, onStep: (zone) => { if (!zone.locked) lane(zone); } });
      lane(spec);
    } else if (atk.shape === 'bolt') {
      Object.assign(spec, {
        shape: 'bolt', x: f.at.x, z: f.at.z, r: Math.min(atk.r * g, cap), vx: 0, vz: 0, speed: atk.speed, dir: yawTo(f.at, a.at), hitOnContact: false,
        // An estimate from the current distance, replaced once the aim is fixed (it cannot land before).
        impact: lockAt + Math.max(0, FA.lockBefore - Math.max(0, dist(f.at, a.at) - atk.r - a.rad) / atk.speed) + (dist(f.at, a.at) + atk.overshoot) / atk.speed,
        onStep: (zone) => boltStep(zone, atk),
      });
    }
    z = F.telegraph(spec);
    ai.zone = z;
    ai.side = null;
    ai.state = 'windup';
    F.emit({ type: 'windup', side: 'foe', id: mv.id, name: mv.name, anim: mv.anim ?? null, ring: { x: z.x, z: z.z, r: z.r }, impactIn: z.impact - F.time, shape: z.shape, attack: atk.name });
  }

  /** A bolt sits on the foe and aims until the lock, then flies straight; it never tracks after. */
  function boltStep(z, atk) {
    if (!z.locked) { z.x = f.at.x; z.z = f.at.z; z.dir = yawTo(f.at, a.at); return; }
    if (z.launchAt === undefined) {
      // The aim is fixed now. Hold the launch back if your creature is so close that the bolt
      // would touch it sooner than lockBefore after the lock.
      const d = dist(z, a.at);
      z.aimAt = { x: a.at.x, z: a.at.z };
      z.dir = yawTo(z, a.at);
      z.launchAt = F.time + Math.max(0, FA.lockBefore - Math.max(0, d - z.r - a.rad) / z.speed);
      z.range = d + atk.overshoot;
      z.impact = Math.max(z.launchAt + z.range / z.speed, F.time + FA.lockBefore);
      // When it would first touch your creature if the creature holds still (>= lock + lockBefore).
      z.contactAt = z.launchAt + Math.max(0, d - z.r - a.rad) / z.speed;
    }
    if (!z.launched && F.time >= z.launchAt) {
      z.launched = true;
      z.vx = Math.sin(z.dir) * z.speed;
      z.vz = Math.cos(z.dir) * z.speed;
      z.hitOnContact = true;
      F.emit({ type: 'launch', side: 'foe', zone: z.id });
    }
  }

  function resolved(z, { inside, grade }) {
    if (z.targets.includes('ally')) {
      // Read the player: did your creature stand in it and take it?
      ai.read.push(inside && grade !== 'perfect' && grade !== 'resonant');
      if (ai.read.length > C.read.window) ai.read.shift();
      const on = ai.read.filter(Boolean).length >= C.read.need;
      if (on !== ai.reading) { ai.reading = on; F.emit({ type: 'read', side: 'foe', on }); }
    }
    if (z.pressed !== null && grade === 'early') guard('parry');
    if (z.parryable && inside && grade === 'perfect') {
      ai.queue = [];
      ai.state = 'stagger';
      ai.until = F.time + A.recover + FA.stagger;
      F.emit({ type: 'stagger', side: 'foe', seconds: FA.stagger });
      return;
    }
    if (z.shape === 'strip') { ai.state = 'charge'; ai.dash = { left: z.length, dir: { x: Math.sin(z.dir), z: Math.cos(z.dir) } }; return; }
    recover();
  }

  function recover() {
    ai.state = 'recover';
    ai.until = F.time + (ai.queue.length ? C.chainWait : A.recover);
  }

  function rest() {
    ai.state = 'rest';
    ai.until = F.time + between(A.rest[0], A.rest[1], F.rng);
    ai.back = A.stepBack && ai.atk?.reach !== undefined ? A.stepBack : 0;
  }

  function guard(reason) {
    if (!A.guard || F.time < (ai.guardReady ?? 0) || f.hp <= 0) return;
    ai.guardReady = F.time + A.guard.cooldown;
    f.buffs.push({ stat: 'def', by: A.guard.by, until: F.time + A.guard.seconds });
    F.emit({ type: 'guard', side: 'foe', seconds: A.guard.seconds, reason });
    if (ai.state === 'rest') { ai.state = 'guard'; ai.until = F.time + A.guard.hold; }
  }

  // Every event since the brain last looked, including those the core pushed after its last step
  // (zones resolve after the brain runs, and the core starts a new event list each step).
  function lookBack(fn) {
    if (ai.evRef && ai.evRef !== F.events) for (let i = ai.evAt; i < ai.evRef.length; i += 1) fn(ai.evRef[i]);
    const from = ai.evRef === F.events ? ai.evAt : 0;
    for (let i = from; i < F.events.length; i += 1) fn(F.events[i]);
    ai.evRef = F.events;
    ai.evAt = F.events.length;
  }

  /** Steps across one of your creature's bolts (rolled once per bolt). */
  function sidestep(dt) {
    const S = C.sidestep;
    if (ai.side) {
      const s = Math.min(ai.side.left, S.speed * dt);
      f.at = keep({ x: f.at.x + ai.side.dir.x * s, z: f.at.z + ai.side.dir.z * s });
      ai.side.left -= s;
      if (ai.side.left <= 1e-6) ai.side = null;
      return true;
    }
    for (const z of F.zones) {
      if (z.owner !== 'ally' || z.shape !== 'bolt' || z.done || ai.seen[z.id]) continue;
      const sp = Math.hypot(z.vx || 0, z.vz || 0);
      if (sp < 1e-6) continue;
      const dx = f.at.x - z.x, dz = f.at.z - z.z;
      if (Math.hypot(dx, dz) > S.notice || dx * z.vx + dz * z.vz <= 0) continue;
      ai.seen[z.id] = true;
      if (F.rng() >= S.chance) continue;
      let nx = -z.vz / sp, nz = z.vx / sp;
      if (dx * nx + dz * nz < 0) { nx = -nx; nz = -nz; }
      ai.side = { dir: { x: nx, z: nz }, left: S.distance };
      F.emit({ type: 'sidestep', side: 'foe', zone: z.id });
      return true;
    }
    return false;
  }

  return {
    step(dt) {
      if (F.over) return;
      if (!ai.enraged && f.hp > 0 && share() <= C.enrage.below) { ai.enraged = true; F.emit({ type: 'enrage', side: 'foe' }); }
      if (A.guard) lookBack((e) => { if (e.type === 'hit' && e.side === 'ally' && e.multiplier < A.guard.resistBelow) guard('resisted'); });
      if (MOBILE.includes(ai.state) && sidestep(dt)) return;
      switch (ai.state) {
        case 'rest':
          if (ai.back > 0) { const s = Math.min(ai.back, A.speed * dt); away(a.at, A.speed, s / A.speed); ai.back -= s; }
          else if (A.keep && !allyBusy()) {
            const d = gap();
            if (d < A.keep[0]) away(a.at, A.kiteSpeed, dt);
            else if (d > A.keep[1]) go(a.at, A.kiteSpeed, dt);
          }
          if (F.time >= ai.until) choose();
          return;
        case 'choose': choose(); return;
        case 'approach':
        case 'backoff': position(dt); return;
        case 'charge': {
          const s = Math.min(ai.dash.left, ai.atk.dashSpeed * dt);
          f.at = keep({ x: f.at.x + ai.dash.dir.x * s, z: f.at.z + ai.dash.dir.z * s });
          ai.dash.left -= s;
          if (ai.dash.left <= 1e-6) recover();
          return;
        }
        case 'recover':
          if (F.time < ai.until) return;
          if (ai.queue.length) next();
          else if (ai.atk?.dart) { ai.state = 'retreat'; ai.until = F.time + A.retreat; }
          else rest();
          return;
        case 'retreat':
          if (!allyBusy()) away(a.at, A.kiteSpeed, dt);
          if (F.time >= ai.until) rest();
          return;
        case 'stagger':
        case 'guard':
          if (F.time >= ai.until) choose();
          return;
        case 'flee':
          // It flinches while your creature winds up a hit, so a chase can still land one.
          if (!allyBusy()) away(a.at, A.escape.speed, dt);
          ai.fleeLeft -= dt;
          if (ai.fleeLeft <= 0) F.end('escaped');
          return;
        default: return; // windup: the zone does the work
      }
    },
  };
}


const BRAINS = {
  basic(F) {
    const ai = F.foe.ai;
    return {
      step(dt) {
        const a = F.ally;
        const f = F.foe;
        const FA = F.L.foeAi;
        if (ai.state === 'rest' || ai.state === 'stagger') {
          // After a contact strike it steps back out of the creature's face.
          if (ai.back > 0) { const d = dist(f.at, a.at) || 1; const s = Math.min(ai.back, FA.speed * dt); f.at = { x: f.at.x + ((f.at.x - a.at.x) / d) * s, z: f.at.z + ((f.at.z - a.at.z) / d) * s }; ai.back -= s; }
          if (F.time >= ai.until) ai.state = 'choose';
          else return;
        }
        if (ai.state === 'choose') {
          // Engine-like weighting: power x type x STAB, cooldowns respected.
          const ready = f.kit.map((id, i) => [id, i]).filter(([, i]) => f.cool[i] <= F.time);
          const pool = ready.length ? ready : f.kit.map((id, i) => [id, i]);
          const w = pool.map(([id]) => { const mv = F.move(id); return (mv.power || FA.supportWeight) * F.roster.typeMultiplier(mv.type, a.type) * (mv.type === f.type ? F.rules.stab : 1); });
          let roll = F.rng() * w.reduce((s, x) => s + x, 0);
          let k = w.findIndex((x) => (roll -= x) <= 0);
          if (k < 0) k = pool.length - 1;
          const [id, slot] = pool[k];
          ai.mv = F.move(id);
          ai.slot = slot;
          ai.state = 'approach';
        }
        const st = F.style(ai.mv);
        if (ai.state === 'approach') {
          if (dist(f.at, a.at) > F.reach(st)) { f.at = toward(f.at, a.at, FA.speed * dt); return; }
          ai.state = 'windup';
          ai.start = F.time;
          ai.impact = F.time + between(FA.telegraph[0], FA.telegraph[1], F.rng);
          // A circle on the creature that follows it until lockBefore s before the impact.
          const z = F.telegraph({
            owner: 'foe', shape: 'circle', x: a.at.x, z: a.at.z, r: st.ring, track: 'ally', lockAt: ai.impact - FA.lockBefore, impact: ai.impact,
            targets: ['ally'], parryable: true, move: ai.mv, scale: FA.damageVs?.[a.m.speciesId] ?? FA.damage,
            onResolve: ({ inside, grade }) => {
              f.cool[ai.slot] = F.time + F.cooldown(ai.mv);
              ai.back = F.style(ai.mv).range < FA.contactBelow ? FA.stepBack : 0;
              ai.state = grade === 'perfect' && inside ? 'stagger' : 'rest';
              ai.until = F.time + FA.recover + (ai.state === 'stagger' ? FA.stagger : between(FA.rest[0], FA.rest[1], F.rng));
              if (ai.state === 'stagger') F.emit({ type: 'stagger', side: 'foe', seconds: FA.stagger });
            },
          });
          ai.zone = z;
          F.emit({ type: 'windup', side: 'foe', id: ai.mv.id, name: ai.mv.name, anim: ai.mv.anim ?? null, ring: { x: z.x, z: z.z, r: z.r }, impactIn: ai.impact - F.time });
        }
      },
    };
  },
  brawler: (F) => archetype(F, 'brawler'),
  skirmisher: (F) => archetype(F, 'skirmisher'),
  bulwark: (F) => archetype(F, 'bulwark'),
};

export function makeBrain(F) {
  const kind = F.cfg.foes.archetypes?.[F.foe.temperament] ?? 'basic';
  return (BRAINS[kind] ?? BRAINS.basic)(F);
}
