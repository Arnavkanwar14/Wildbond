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
// Patterns (several zones thrown as one attack, foes.js): the creature barks once, for the lead
// zone, and always before a signature attack (will.bark.signatures); its hold roll is one per
// pattern, and it moves when ANY locked zone would catch it, to a heading clear of all of them
// (and, for an archetype's attacks, not through the foe; the basic brain keeps its original pick).
import { caught as caughtBy, fairHeadings } from './foes.js';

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

  /** Would the creature at p be caught by zone z (its own pad + extra)? A bolt is tested along the rest of its path. */
  const caught = (z, p, extra = 0) => caughtBy(F, z, p, extra);

  return {
    onZone(z) {
      if (!B || !z.targets?.includes('ally')) return;
      if (z.group !== undefined && !z.lead) return; // one bark per pattern
      const mult = z.mult ?? z.scale / base();
      if (!(B.signatures && z.signature) && mult < B.mult && area(z) < B.area) return;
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
      const locked = F.zones.filter((z) => z.owner === 'foe' && z.locked && !z.done && z.targets.includes('ally'));
      if (!locked.some((z) => caught(z, a.at))) return null; // already clear: hold
      const key = t.group !== undefined ? 'g' + t.group : t.id;
      if (rolled[key] === undefined) {
        const k = Math.min(1, (F.bond - H.bond) / Math.max(1e-6, F.bondMax - H.bond));
        rolled[key] = F.rng() < H.chance + (H.chanceMax - H.chance) * k;
      }
      if (!rolled[key] || F.time < t.lockAt + H.react) return null;
      const L = F.L.ally.leapDistance;
      let best = null, bestD = Infinity;
      for (const dir of fairHeadings(F, locked, { margin: H.margin, n: H.directions, body: locked.some((z) => z.group !== undefined) })) {
        const land = { x: a.at.x + dir.x * L, z: a.at.z + dir.z * L };
        const d = Math.hypot(land.x - F.app.at.x, land.z - F.app.at.z);
        if (d < bestD) { best = dir; bestD = d; }
      }
      return best;
    },
  };
}
