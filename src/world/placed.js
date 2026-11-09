// A record of what was set on the ground and where its underside is, so
// scripts/checks/placement.mjs can compare every object's base with the terrain under it.
// Each entry keeps the lowest point of the piece and a few points of its underside (the
// vertices within BASE metres of that lowest point), all in world space.
export const placed = [];

const BASE = 0.12;
const SAMPLES = 12;

/** The underside of a geometry: its lowest y and up to SAMPLES of its lowest vertices (x, z). */
export function underside(geo) {
  const pos = geo.attributes.position;
  let min = Infinity;
  for (let i = 0; i < pos.count; i += 1) min = Math.min(min, pos.getY(i));
  const low = [];
  for (let i = 0; i < pos.count; i += 1) if (pos.getY(i) < min + BASE) low.push([pos.getX(i), pos.getZ(i)]);
  // Spread the samples over the underside: its extreme points first, then evenly through it.
  const pick = new Set();
  for (const f of [(p) => p[0], (p) => -p[0], (p) => p[1], (p) => -p[1], (p) => p[0] + p[1], (p) => p[0] - p[1], (p) => -p[0] + p[1], (p) => -p[0] - p[1]]) {
    let best = 0;
    low.forEach((p, i) => { if (f(p) > f(low[best])) best = i; });
    pick.add(best);
  }
  for (let k = 0; pick.size < SAMPLES && k < low.length; k += Math.max(1, Math.floor(low.length / SAMPLES))) pick.add(k);
  const pts = [...pick].map((i) => low[i]);
  const cx = low.reduce((s, p) => s + p[0], 0) / low.length;
  const cz = low.reduce((s, p) => s + p[1], 0) / low.length;
  return { base: min, points: [[cx, cz], ...pts] };
}

/** How far a world-space geometry's underside sits above the lowest ground under it (< 0 = below). */
export function gapUnder(geo, heightAt) {
  const u = underside(geo);
  return u.base - Math.min(...u.points.map(([x, z]) => heightAt(x, z)));
}

/** Note a world-space geometry that stands on the ground. */
export function record(kind, id, geo) {
  const u = underside(geo);
  placed.push({ kind, id, x: u.points[0][0], z: u.points[0][1], ...u });
}
