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
// 'basic' is the trial's original foe, moved here unchanged (it only gained a `tell` on its windup
// and a 'tell' event on its stagger, neither touches F.rng): the sim reproduces its numbers exactly.
// 'brawler', 'skirmisher' and 'bulwark' are the three archetypes (live-foes.json), see archetype() below.
//
// Events the archetypes add for the staging (besides lock/hit/... from the core):
//   windup  { id, name, anim, ring, impactIn, shape, attack, tell, pattern, signature, zones }  (one per attack, however many zones)
//   tell    { side: 'foe', tell: 'guard' | 'flee' | 'enrage' | 'stagger' }  state changes to pose
//   dash    the foe starts running down a lane (F.foe.ghost is true until it stops)
//   feint   { tell: 'crouch' } a brawler's fake lunge between strings     hop   a skirmisher's hop
//   whiff   { seconds } a signature attack missed with every zone: a longer recovery (an opening)
//   exposed { seconds } a signature attack was perfectly parried: its defence drops
// F.foe.face is a yaw hint (the way the foe means to face: your creature, or the lane it runs).
import { dist, toward, between } from './util.js';
import { contains, yawTo } from './zones.js';

/** Would a creature centred at p be caught by zone z (the pad the core tests it with, plus extra)?
 * A bolt is tested along the rest of its path (it hits on contact anywhere on it). */
export function caught(F, z, p, extra = 0) {
  const pad = (z.pad === 'body' ? F.ally.rad : z.pad ?? 0) + extra;
  if (z.shape === 'bolt' && z.speed) {
    const left = z.launched ? Math.hypot(z.vx, z.vz) * Math.max(0, z.impact - F.time) : (z.range ?? 0);
    return contains({ shape: 'strip', x: z.x, z: z.z, dir: z.dir, length: left + z.r, width: 2 * z.r }, p, pad) || contains(z, p, pad);
  }
  return contains(z, p, pad);
}

/**
 * The leap headings (unit { x, z }, n evenly spaced (default live-foes.json common.fair.headings), heading 0 = +Z) from `from` that land
 * live.json ally.leapDistance away clear of every zone in `zones` by `margin`. With `body`, a
 * heading whose leap passes through the foe's body is not clear either (the core pushes the
 * creature out of it mid-leap unless the foe is a ghost).
 */
export function fairHeadings(F, zones, { from = F.ally.at, margin = 0, n = F.cfg.foes.common.fair.headings, body = true } = {}) {
  const L = F.L.ally.leapDistance;
  const f = F.foe.at;
  const min = F.ally.rad + F.foe.rad - 1e-6;
  const out = [];
  // A creature inside the foe's body is about to be pushed out of it (live.js separate()): leap from there.
  const d0 = dist(from, f);
  if (body && !F.foe.ghost && !F.ally.ghost && d0 < min) {
    const ux = d0 > 1e-4 ? (from.x - f.x) / d0 : 1, uz = d0 > 1e-4 ? (from.z - f.z) / d0 : 0;
    from = { x: f.x + ux * (min + 1e-6), z: f.z + uz * (min + 1e-6) };
  }
  for (let i = 0; i < n; i += 1) {
    const th = (2 * Math.PI * i) / n;
    const dir = { x: Math.sin(th), z: Math.cos(th) };
    const land = { x: from.x + dir.x * L, z: from.z + dir.z * L };
    if (body && !F.foe.ghost && dist(from, f) >= min) {
      // Closest approach of the leap segment to the foe's centre.
      const t = Math.max(0, Math.min(L, (f.x - from.x) * dir.x + (f.z - from.z) * dir.z));
      if (Math.hypot(from.x + dir.x * t - f.x, from.z + dir.z * t - f.z) < min) continue;
    }
    if (zones.some((z) => caught(F, z, land, margin))) continue;
    out.push(dir);
  }
  return out;
}

// The three archetypes (data/live-foes.json brawler / skirmisher / bulwark) share one state machine;
// the data decides what each throws and how it moves. ai.state is one of:
//   rest      between strings: the brawler steps back then circles your creature (and feints), the
//             skirmisher kites and hops back and sideways, the bulwark turns to you and edges in
//   choose    picks a string of attacks (or, for a skirmisher at low HP, runs for it)
//   approach  closes to the next attack's reach (or into its `from` band)
//   backoff   a brawler making room for a charge
//   windup    an attack's zones are out; the foe stands still until they land
//   charge    dashing down a lane (F.foe.ghost): it starts before the impact so the body runs
//             through the lane as it lands, and ends past your creature
//   recover   after an attack: a short pause, then the next attack of the string or rest
//   retreat   a skirmisher pulling out after a dart
//   stagger   after a perfect parry
//   guard     a bulwark planted with its guard up
//   flee      a skirmisher running for it; F.end('escaped') when it gets away
//
// An ATTACK is one or more zones (`parts` in the data; a plain attack is one part). Every part is
// thrown on the same step, follows its anchor (your creature or the foe) as one rigid pattern, and
// every part locks on the same step, at least live.foeAi.lockBefore s before its first impact; the
// parts then land `delay` s apart. The core gives the creature ONE leap per stretch of locked
// zones, so at the lock the brain checks the whole pattern: some leap heading (fairHeadings) must
// land clear of every part, or the pattern is shrunk (and, failing that, loses its last parts)
// until one does. The next attack of a string winds up only after the last part landed, so
// locked zones on your creature always belong to one pattern.
const MOBILE = ['rest', 'approach', 'backoff', 'retreat'];

function archetype(F, kind) {
  const C = F.cfg.foes.common;
  const D = F.cfg.foes[kind];
  const FA = F.L.foeAi;
  const f = F.foe;
  const a = F.ally;
  const ai = f.ai;
  // This species' signature attacks join the archetype's (whatever the temperament).
  const sp = F.cfg.foes.species?.[f.m.speciesId];
  const A = { ...D, attacks: { ...D.attacks }, strings: [...D.strings] };
  for (const [name, atk] of Object.entries(sp?.attacks ?? {})) A.attacks[name] = { ...atk, signature: true };
  A.strings.push(...(sp?.strings ?? []));
  Object.assign(ai, { read: [], reading: false, seen: {}, queue: [], enraged: false, side: null, attacks: A.attacks, groups: 0, fitted: 0, dropped: 0 });
  // The opening rest has rolled nothing yet: circle one way, first hop / flip after the shortest wait.
  Object.assign(ai, { orbit: 1, flipAt: A.circle?.flip[0] ?? 0, hopAt: A.hop?.every[0] ?? 0, feint: null });
  const base = FA.damageVs?.[a.m.speciesId] ?? FA.damage;
  // Unparryable zones stay small enough that one leap clears them.
  const cap = F.L.ally.leapDistance - a.rad - C.escapeMargin;
  const kit = f.kit.map((id) => F.move(id));
  const pool = kit.some((m) => m.power > 0) ? kit.filter((m) => m.power > 0) : kit;
  const strength = (m) => (m.power || 0) * (m.hits || 1);

  /** The kit move that supplies an attack's type and power: strong, weak, ranged (else weak), or
   * own (the strongest of the species' own type, else strong). */
  const pick = (how) => {
    if (how === 'ranged') { const r = pool.find((m) => C.rangedStyles.includes(F.styleName(m))); if (r) return r; }
    if (how === 'own') { const own = pool.filter((m) => m.type === f.type); if (own.length) return own.reduce((b, m) => (strength(m) > strength(b) ? m : b)); how = 'strong'; }
    return pool.reduce((b, m) => ((how === 'strong' ? strength(m) > strength(b) : strength(m) < strength(b)) ? m : b));
  };
  const share = () => f.hp / f.maxHp;
  /** Keeps a point within R m of the fight centre (default leashShare x leash). */
  const keep = (p, R = F.L.leash * C.leashShare) => {
    const d = dist(p, F.centre);
    return d <= R ? p : { x: F.centre.x + ((p.x - F.centre.x) * R) / d, z: F.centre.z + ((p.z - F.centre.z) * R) / d };
  };
  // Repositioning between attacks (kiting, hops, circling, retreats) stays within A.room m of the
  // fight centre, so a foe that keeps backing off slides round the fight instead of dragging the
  // player out to the leash. A foe already further out (it chased your creature there) is never
  // pulled in by it, only kept from drifting further.
  const room = Math.min(A.room ?? Infinity, F.L.leash * C.leashShare);
  const inRoom = (p, R = room) => keep(p, Math.max(R, dist(f.at, F.centre)));
  const go = (target, speed, dt) => { f.at = keep(toward(f.at, target, speed * dt)); };
  const shift = (dx, dz) => { f.at = inRoom({ x: f.at.x + dx, z: f.at.z + dz }); };
  const away = (from, speed, dt, R = room) => {
    const d = dist(f.at, from);
    const ux = d > 1e-4 ? (f.at.x - from.x) / d : 1, uz = d > 1e-4 ? (f.at.z - from.z) / d : 0;
    f.at = inRoom({ x: f.at.x + ux * speed * dt, z: f.at.z + uz * speed * dt }, R);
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
      if (F.rng() < A.escape.chance) {
        ai.state = 'flee'; ai.fleeLeft = A.escape.seconds;
        F.emit({ type: 'flee', side: 'foe' });
        F.emit({ type: 'tell', side: 'foe', tell: 'flee' });
        return;
      }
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
      if (d < atk.from[0] && A.backoff && F.time < ai.backoffUntil) { ai.state = 'backoff'; away(a.at, A.backoff.speed, dt, F.L.leash * C.leashShare); return; }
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

  /** The aim frame: u from the foe toward your creature, v to its side, aim = u's yaw. */
  function frame() {
    const d = dist(f.at, a.at);
    const u = d > 1e-4 ? { x: (a.at.x - f.at.x) / d, z: (a.at.z - f.at.z) / d } : { x: 0, z: 1 };
    return { d, u, v: { x: u.z, z: -u.x }, aim: Math.atan2(u.x, u.z) };
  }

  /** Puts one part where it belongs now (before the lock it follows its anchor every step). */
  function place(z, P) {
    const fr = frame();
    const along = P.along ?? 0, across = P.across ?? 0;
    const turn = ((P.turn ?? 0) * Math.PI) / 180;
    const on = (p) => ({ x: p.x + fr.u.x * along + fr.v.x * across, z: p.z + fr.u.z * along + fr.v.z * across });
    if (z.shape === 'circle') { const c = on(P.at === 'self' ? f.at : a.at); z.x = c.x; z.z = c.z; return; }
    if (z.shape === 'cone') {
      let swing = 0;
      if (P.swing) {
        // Swings from side to side with a shrinking arc and settles on your creature at the lock.
        const q = Math.min(1, Math.max(0, (F.time - z.start) / Math.max(1e-3, z.lockAt - z.start)));
        swing = (((P.swing.deg / 2) * Math.PI) / 180) * (1 - q) * Math.cos(Math.PI * P.swing.waves * q);
      }
      z.x = f.at.x; z.z = f.at.z; z.dir = fr.aim + turn + swing;
      return;
    }
    if (z.shape === 'strip') {
      z.dir = fr.aim + turn;
      if (P.centred) {
        const c = on(a.at);
        z.x = c.x - Math.sin(z.dir) * z.length * 0.5; z.z = c.z - Math.cos(z.dir) * z.length * 0.5;
      } else {
        z.x = f.at.x; z.z = f.at.z;
        z.length = Math.min(fr.d + (P.overshoot ?? 0), laneRoom(f.at, z.dir));
      }
      return;
    }
    if (z.shape === 'bolt') {
      // Sits on the foe and aims at a point beside your creature (across: a fan) until the lock.
      const target = { x: a.at.x + fr.v.x * across, z: a.at.z + fr.v.z * across };
      z.x = f.at.x; z.z = f.at.z; z.dir = yawTo(f.at, target);
      const gapNow = Math.max(0, fr.d - z.r - a.rad);
      if (z.launchAt === undefined) z.impact = z.lockAt + Math.max(0, FA.lockBefore - gapNow / z.speed) + (P.delay ?? 0) + (dist(f.at, target) + (P.overshoot ?? 0)) / z.speed;
    }
  }

  /** At the lock a bolt's aim is fixed; its launch is held back if your creature is so close that
   * it would touch sooner than lockBefore after the lock (and by the part's delay). */
  function aimBolt(z, P) {
    const fr = frame();
    const across = P.across ?? 0;
    const target = { x: a.at.x + fr.v.x * across, z: a.at.z + fr.v.z * across };
    const gapNow = Math.max(0, fr.d - z.r - a.rad);
    z.aimAt = target;
    z.dir = yawTo(z, target);
    z.launchAt = F.time + Math.max(0, FA.lockBefore - gapNow / z.speed) + (P.delay ?? 0);
    z.range = dist(z, target) + (P.overshoot ?? 0);
    z.impact = Math.max(z.launchAt + z.range / z.speed, F.time + FA.lockBefore);
    // When it would first touch your creature if the creature holds still (>= lock + lockBefore).
    z.contactAt = z.launchAt + gapNow / z.speed;
  }

  function windup() {
    const atk = ai.atk;
    const mv = ai.mv;
    const parts = atk.parts ?? [atk];
    // Reading the player grows single attacks; a pattern is already big.
    const g = ai.reading && parts.length === 1 ? C.read.grow : 1;
    // The core locks on the first step at or after lockAt, so lockSlack keeps the lead >= lockBefore.
    const tl = Math.max(between(atk.telegraph[0], atk.telegraph[1], F.rng) * (ai.enraged ? C.enrage.telegraph : 1), FA.lockBefore + C.lockSlack + C.minTrack);
    const first = F.time + tl;
    const lockAt = first - FA.lockBefore - C.lockSlack;
    ai.groups += 1;
    const pat = { atk, parts, zones: [], left: parts.length, inside: 0, perfect: 0, took: false, parryable: false, final: false, done: false, lockAt, group: ai.groups };
    ai.pat = pat;
    ai.dash = null;
    parts.forEach((P, i) => {
      const mult = atk.mult * (P.mult ?? 1);
      const parryable = !!(P.parryable ?? atk.parryable);
      pat.parryable ||= parryable;
      const onAlly = P.shape === 'circle' && P.at === 'ally' && !P.along && !P.across;
      let z = null;
      const spec = {
        owner: 'foe', start: F.time, targets: (P.apprentice ?? atk.apprentice) ? ['ally', 'apprentice'] : ['ally'], impact: first + (P.delay ?? 0), lockAt, parryable,
        // pad: a ring that sits ON your creature hits it when its centre is inside (as the basic
        // brain's, and as drawn); areas it must get its body out of (around the foe, beside it,
        // cones, lanes, bolts) hit when the body touches them. Always a number, not 'body': the
        // core tests the apprentice with the same pad.
        move: mv, scale: base * mult, mult, attack: atk.name, part: i, group: pat.group, lead: i === 0, signature: !!atk.signature, pattern: atk.pattern ?? null,
        pad: onAlly ? 0 : a.rad, track: null, shape: P.shape, x: f.at.x, z: f.at.z, dir: 0,
        onResolve: (o) => partResolved(z, o),
      };
      if (P.shape === 'circle') spec.r = P.r * g + (P.at === 'self' ? bigger : 0);
      else if (P.shape === 'cone') Object.assign(spec, { r: P.r * g + bigger, angle: (P.angle * Math.PI) / 180 });
      else if (P.shape === 'strip') {
        const width = Math.min(P.width * g, 2 * cap);
        // r: the lane's half width, for readers that only know circles (HUD ring, sim bots).
        Object.assign(spec, { width, r: width / 2, length: P.centred ? P.length : 0 });
      } else if (P.shape === 'bolt') Object.assign(spec, { r: Math.min(P.r * g, cap), vx: 0, vz: 0, speed: P.speed, hitOnContact: false, onStep: (zone) => launch(zone) });
      if (atk.arc) spec.arcFrom = { x: f.at.x, z: f.at.z };
      place(spec, P);
      z = F.telegraph(spec);
      z.def = P;
      pat.zones.push(z);
    });
    const z0 = pat.zones[0];
    ai.zone = z0;
    ai.side = null;
    ai.state = 'windup';
    F.emit({ type: 'windup', side: 'foe', id: mv.id, name: mv.name, anim: mv.anim ?? null, ring: { x: z0.x, z: z0.z, r: z0.r }, impactIn: z0.impact - F.time, shape: z0.shape, attack: atk.name, tell: atk.tell ?? null, pattern: atk.pattern ?? null, signature: !!atk.signature, zones: pat.zones.map((z) => z.id) });
  }

  function launch(z) {
    if (z.launched || z.launchAt === undefined || F.time < z.launchAt) return;
    z.launched = true;
    z.vx = Math.sin(z.dir) * z.speed;
    z.vz = Math.cos(z.dir) * z.speed;
    z.hitOnContact = true;
    F.emit({ type: 'launch', side: 'foe', zone: z.id });
  }

  /** Before the lock: the pattern follows. On the lock step: final aim, then the fairness fit. */
  function tickPattern() {
    const pat = ai.pat;
    if (!pat || pat.final) return;
    const live = pat.zones.filter((z) => !z.done);
    if (F.time < pat.lockAt) { for (const z of live) place(z, z.def); return; }
    pat.final = true;
    const settle = () => { for (const z of pat.zones) { place(z, z.def); if (z.shape === 'bolt') aimBolt(z, z.def); } };
    settle();
    const others = () => F.zones.filter((z) => z.owner === 'foe' && !z.done && z.targets.includes('ally'));
    const fair = () => fairHeadings(F, others(), { margin: C.fair.margin, n: C.fair.headings }).length > 0;
    let tries = 0;
    const shrink = () => {
      tries += 1;
      for (const z of pat.zones) {
        z.r *= C.fair.shrink;
        if (z.width !== undefined) { z.width *= C.fair.shrink; z.r = z.width / 2; }
        if (z.shape === 'cone') z.angle *= C.fair.shrink;
      }
      settle();
    };
    while (!fair() && tries < C.fair.tries) shrink();
    // Still no clear heading: the last parts are dropped (never the first), then the rest shrinks on.
    while (!fair() && pat.zones.length > 1) {
      const z = pat.zones.pop();
      z.done = true;
      pat.left -= 1;
      ai.dropped += 1;
    }
    while (!fair() && tries < C.fair.lastTries) shrink();
    if (tries) ai.fitted += 1;
    const lane = pat.atk.dashSpeed ? pat.zones.find((z) => z.shape === 'strip') : null;
    if (lane) {
      // The run starts so the body reaches where your creature stood at the impact; if that is
      // further than the lock lead allows, it runs faster. It runs the whole lane.
      const along = Math.min(lane.length, dist(f.at, a.at));
      let speed = pat.atk.dashSpeed, start = lane.impact - along / speed;
      if (start < F.time) { start = F.time; speed = along / Math.max(1e-3, lane.impact - F.time); }
      speed = Math.max(speed, pat.atk.dashSpeed);
      ai.dash = { start, speed, left: lane.length, dir: { x: Math.sin(lane.dir), z: Math.cos(lane.dir) }, yaw: lane.dir, extra: 0, zone: lane.id };
    }
  }

  function partResolved(z, { inside, grade }) {
    const pat = ai.pat;
    if (z.pressed !== null && grade === 'early') guard('parry');
    if (!pat || !pat.zones.includes(z)) return;
    pat.left -= 1;
    if (inside) {
      pat.inside += 1;
      if (z.parryable && grade === 'perfect') pat.perfect += 1;
      if (grade !== 'perfect' && grade !== 'resonant') pat.took = true;
    }
    if (pat.left > 0) return;
    pat.done = true;
    if (ai.state !== 'charge') afterPattern();
  }

  function afterPattern() {
    const pat = ai.pat;
    ai.pat = null;
    // Read the player: did your creature stand in it and take it?
    ai.read.push(pat.took);
    if (ai.read.length > C.read.window) ai.read.shift();
    const on = ai.read.filter(Boolean).length >= C.read.need;
    if (on !== ai.reading) { ai.reading = on; F.emit({ type: 'read', side: 'foe', on }); }
    const S = C.signature;
    if (pat.parryable && pat.inside > 0 && pat.perfect === pat.inside) {
      // Every zone that reached it was parried perfectly.
      const k = pat.atk.signature ? S.stagger : 1;
      ai.queue = [];
      ai.state = 'stagger';
      ai.until = F.time + A.recover + FA.stagger * k;
      F.emit({ type: 'stagger', side: 'foe', seconds: FA.stagger * k });
      F.emit({ type: 'tell', side: 'foe', tell: 'stagger' });
      if (pat.atk.signature) {
        f.buffs.push({ stat: 'def', by: S.exposed.by, until: F.time + S.exposed.seconds });
        F.emit({ type: 'exposed', side: 'foe', seconds: S.exposed.seconds });
      }
      return;
    }
    recover();
    if (pat.atk.signature && pat.inside === 0) {
      ai.until += S.whiff;
      F.emit({ type: 'whiff', side: 'foe', seconds: S.whiff });
    }
  }

  function recover() {
    ai.state = 'recover';
    ai.until = F.time + (ai.queue.length ? C.chainWait : A.recover);
  }

  function rest() {
    ai.state = 'rest';
    ai.until = F.time + between(A.rest[0], A.rest[1], F.rng);
    ai.back = A.stepBack && ai.atk?.reach !== undefined ? A.stepBack : 0;
    // Movement between strings: one set of rolls per rest.
    if (A.circle) {
      ai.orbit = F.rng() < 0.5 ? 1 : -1;
      ai.flipAt = F.time + between(A.circle.flip[0], A.circle.flip[1], F.rng);
    }
    if (A.feint) ai.feint = F.rng() < A.feint.chance ? { at: F.time + between(A.feint.after[0], A.feint.after[1], F.rng), phase: null, left: 0 } : null;
    if (A.hop) ai.hopAt = F.time + between(A.hop.every[0], A.hop.every[1], F.rng);
  }

  function guard(reason) {
    if (!A.guard || F.time < (ai.guardReady ?? 0) || f.hp <= 0) return;
    ai.guardReady = F.time + A.guard.cooldown;
    f.buffs.push({ stat: 'def', by: A.guard.by, until: F.time + A.guard.seconds });
    F.emit({ type: 'guard', side: 'foe', seconds: A.guard.seconds, reason });
    F.emit({ type: 'tell', side: 'foe', tell: 'guard' });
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
      shift(ai.side.dir.x * s, ai.side.dir.z * s);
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

  /** Between strings: never standing about. */
  function restMove(dt) {
    if (ai.back > 0) { const s = Math.min(ai.back, A.speed * dt); away(a.at, A.speed, s / A.speed); ai.back -= s; return; }
    if (allyBusy()) return; // a foe that drifted then would make your creature's hit whiff
    const fr = frame();
    if (A.circle) {
      // Brawler: circles your creature at circle.radius (pulled back to it radially), flipping
      // direction now and then; a feint is a quick lunge in and straight back out.
      const Fe = ai.feint;
      if (Fe && Fe.phase === null && F.time >= Fe.at) { Fe.phase = 'in'; Fe.left = A.feint.distance; F.emit({ type: 'feint', side: 'foe', tell: 'crouch' }); }
      if (Fe && Fe.phase) {
        const s = Math.min(Fe.left, A.feint.speed * dt);
        const sign = Fe.phase === 'in' ? 1 : -1;
        if (Fe.phase === 'in' && fr.d - s < a.rad + f.rad + A.feint.closest) Fe.left = 0;
        else { shift(fr.u.x * s * sign, fr.u.z * s * sign); Fe.left -= s; }
        if (Fe.left <= 1e-6) { if (Fe.phase === 'in') { Fe.phase = 'out'; Fe.left = A.feint.distance; } else ai.feint = null; }
        return;
      }
      if (F.time >= ai.flipAt) { ai.orbit = -ai.orbit; ai.flipAt = F.time + between(A.circle.flip[0], A.circle.flip[1], F.rng); }
      const err = gap() - A.circle.radius;
      const radial = Math.sign(err) * Math.min(Math.abs(err), A.circle.pull * dt);
      // u points from the foe to your creature: +u closes in, -u backs off.
      const t = A.circle.speed * dt * ai.orbit;
      shift(fr.u.x * radial + fr.v.x * t, fr.u.z * radial + fr.v.z * t);
      return;
    }
    if (A.keep) {
      const d = gap();
      if (d < A.keep[0]) { away(a.at, A.kiteSpeed, dt); return; }
      if (d > A.keep[1]) { go(a.at, A.kiteSpeed, dt); return; }
    }
    if (A.hop) {
      // Skirmisher: hops back and sideways every so often (within its room of the fight centre).
      if (!ai.hop && F.time >= ai.hopAt) {
        const s = F.rng() < 0.5 ? 1 : -1;
        const bx = -fr.u.x * A.hop.back + fr.v.x * s, bz = -fr.u.z * A.hop.back + fr.v.z * s;
        const l = Math.hypot(bx, bz) || 1;
        ai.hop = { dir: { x: bx / l, z: bz / l }, left: A.hop.distance };
        ai.hopSide = s;
        ai.hopAt = F.time + between(A.hop.every[0], A.hop.every[1], F.rng);
        F.emit({ type: 'hop', side: 'foe' });
      }
      if (ai.hop) {
        const s = Math.min(ai.hop.left, A.hop.speed * dt);
        shift(ai.hop.dir.x * s, ai.hop.dir.z * s);
        ai.hop.left -= s;
        if (ai.hop.left <= 1e-6) ai.hop = null;
      } else shift(fr.v.x * (ai.hopSide ?? 1) * A.hop.drift * dt, fr.v.z * (ai.hopSide ?? 1) * A.hop.drift * dt); // drifts on between hops
      return;
    }
    if (A.edge) {
      // Bulwark: turns to you and edges in, then sidles round you at arm's length.
      const d = gap();
      if (d > A.edge.to) go(a.at, A.edge.speed, dt);
      else shift(fr.v.x * A.edge.sidle * dt, fr.v.z * A.edge.sidle * dt);
    }
  }

  return {
    step(dt) {
      if (F.over) return;
      if (ai.state !== 'charge') f.ghost = false;
      if (!ai.enraged && f.hp > 0 && share() <= C.enrage.below) {
        ai.enraged = true;
        F.emit({ type: 'enrage', side: 'foe' });
        F.emit({ type: 'tell', side: 'foe', tell: 'enrage' });
      }
      if (A.guard) lookBack((e) => { if (e.type === 'hit' && e.side === 'ally' && e.multiplier < A.guard.resistBelow) guard('resisted'); });
      tickPattern();
      f.face = ai.state === 'charge' && ai.dash ? ai.dash.yaw : yawTo(f.at, a.at);
      if (MOBILE.includes(ai.state) && sidestep(dt)) return;
      switch (ai.state) {
        case 'rest':
          restMove(dt);
          if (F.time >= ai.until) choose();
          return;
        case 'choose': choose(); return;
        case 'approach':
        case 'backoff': position(dt); return;
        case 'windup':
          // Starts on the frame its run begins in (a run shorter than a frame still starts before the impact).
          if (ai.dash && F.time + dt >= ai.dash.start) {
            ai.state = 'charge';
            f.ghost = true;
            F.emit({ type: 'dash', side: 'foe', zone: ai.dash.zone });
          }
          return;
        case 'charge': {
          const D2 = ai.dash;
          const s = Math.max(0, Math.min(D2.left > 1e-6 ? D2.left : C.dashClear, D2.speed * dt));
          f.at = keep({ x: f.at.x + D2.dir.x * s, z: f.at.z + D2.dir.z * s });
          if (D2.left > 1e-6) { D2.left -= s; return; }
          // Past the lane's end: slide on until the bodies are clear (at most dashClear m), so the
          // core's separate() never teleports your creature out of the foe.
          D2.extra += s;
          if (dist(f.at, a.at) < a.rad + f.rad && D2.extra < C.dashClear) return;
          f.ghost = false;
          ai.dash = null;
          if (ai.pat?.done) afterPattern();
          else if (ai.pat) ai.state = 'windup';
          else recover();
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
          if (!allyBusy()) away(a.at, A.escape.speed, dt, F.L.leash * C.leashShare);
          ai.fleeLeft -= dt;
          if (ai.fleeLeft <= 0) F.end('escaped');
          return;
        default: return;
      }
    },
  };
}


const BRAINS = {
  basic(F) {
    const ai = F.foe.ai;
    const tells = F.cfg.foes.basicTells ?? {};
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
              if (ai.state === 'stagger') { F.emit({ type: 'stagger', side: 'foe', seconds: FA.stagger }); F.emit({ type: 'tell', side: 'foe', tell: 'stagger' }); }
            },
          });
          ai.zone = z;
          F.emit({ type: 'windup', side: 'foe', id: ai.mv.id, name: ai.mv.name, anim: ai.mv.anim ?? null, ring: { x: z.x, z: z.z, r: z.r }, impactIn: ai.impact - F.time, tell: tells[F.styleName(ai.mv)] ?? tells.default ?? null });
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
