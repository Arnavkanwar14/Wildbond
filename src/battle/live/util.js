// Small pure helpers shared by the live-fight modules.
export const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
export const toward = (p, target, d) => {
  const len = dist(p, target);
  if (len <= d || len < 1e-6) return { x: target.x, z: target.z };
  return { x: p.x + ((target.x - p.x) / len) * d, z: p.z + ((target.z - p.z) / len) * d };
};
export const between = (lo, hi, rng) => lo + (hi - lo) * rng();
