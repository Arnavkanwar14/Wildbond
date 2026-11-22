// Your creature's own will in the live fight. OWNER: the foe-brains agent (with data/live-foes.json `will`).
//
// makeWill(F) returns hooks the core calls:
//   onZone(zone)  a new foe zone was thrown (bark a warning before a big one: F.emit({ type: 'bark', ... }))
//   onHold(dt)    a locked foe zone is out and the apprentice is NOT stepping: return a unit
//                 direction { x, z } to make the creature dash that way on its own (high Bond), or null to hold
//
// Bark: a zone is BIG when its attack multiplier (zone.mult from the foe brains; a basic zone counts
// as 1) reaches will.bark.mult or its area reaches will.bark.area. The bark comes will.bark.delay s
// after the throw, but no later than beforeLock s before the lock, so it warns while there is time.
// Hold: below will.hold.bond the creature has no will of its own (and rolls nothing, so a fight
// without Bond plays exactly as before). At or above it, it rolls once per locked zone and, react s
// after the lock, picks the heading (of `directions`) whose leap lands clear of every locked zone on
// it, nearest the apprentice. With no will data at all it barks at nothing and always holds.
import { contains } from './zones.js';

/** A zone's ground area in m2 at the throw (a strip uses its current length). */
function area(z) {
  if (z.shape === 'circle' || z.shape === 'bolt') return Math.PI * z.r * z.r;
  if (z.shape === 'cone') return 0.5 * z.r * z.r * z.angle;
  if (z.shape === 'strip') return z.length * z.width;
  return 0;
}

export function makeWill(F) {
  const W = F.cfg.foes?.will ?? {};
  const B = W.bark;
  const H = W.hold;
  const rolled = {}; // zone id -> did the creature decide to move for it
  const base = () => F.L.foeAi.damageVs?.[F.ally.m.speciesId] ?? F.L.foeAi.damage;

  // The pad the core tests this zone with (a number, or 'body' = the creature's radius).
  const padOf = (z) => (z.pad === 'body' ? F.ally.rad : z.pad ?? 0);
  /** Would the creature at p be caught by zone z (its own pad + extra)? A bolt is tested along the rest of its path. */
  const caught = (z, p, extra = 0) => {
    const pad = padOf(z) + extra;
    if (z.shape === 'bolt' && z.speed) {
      const left = z.launched ? Math.hypot(z.vx, z.vz) * Math.max(0, z.impact - F.time) : (z.range ?? 0);
      return contains({ shape: 'strip', x: z.x, z: z.z, dir: z.dir, length: left + z.r, width: 2 * z.r }, p, pad) || contains(z, p, pad);
    }
    return contains(z, p, pad);
  };

  return {
    onZone(z) {
      if (!B || !z.targets?.includes('ally')) return;
      const mult = z.mult ?? z.scale / base();
      if (mult < B.mult && area(z) < B.area) return;
      const at = Math.max(z.start, Math.min(z.start + B.delay, z.lockAt - B.beforeLock));
      const prev = z.onStep;
      let barked = false;
      z.onStep = (zone, dt) => {
        prev?.(zone, dt);
        if (!barked && F.time >= at) { barked = true; F.emit({ type: 'bark', zone: zone.id }); }
      };
    },

    onHold() {
      if (!H || F.bond < H.bond) return null;
      const t = F.threat();
      if (!t || !t.locked) return null;
      const a = F.ally;
      if (!caught(t, a.at)) return null; // already clear: hold
      if (rolled[t.id] === undefined) {
        const k = Math.min(1, (F.bond - H.bond) / Math.max(1e-6, F.bondMax - H.bond));
        rolled[t.id] = F.rng() < H.chance + (H.chanceMax - H.chance) * k;
      }
      if (!rolled[t.id] || F.time < t.lockAt + H.react) return null;
      const locked = F.zones.filter((z) => z.owner === 'foe' && z.locked && !z.done && z.targets.includes('ally'));
      const L = F.L.ally.leapDistance;
      let best = null, bestD = Infinity;
      for (let i = 0; i < H.directions; i += 1) {
        const th = (2 * Math.PI * i) / H.directions;
        const dir = { x: Math.sin(th), z: Math.cos(th) };
        const land = { x: a.at.x + dir.x * L, z: a.at.z + dir.z * L };
        if (locked.some((z) => caught(z, land, H.margin))) continue;
        const d = Math.hypot(land.x - F.app.at.x, land.z - F.app.at.z);
        if (d < bestD) { best = dir; bestD = d; }
      }
      return best;
    },
  };
}
