// Telegraph zones for the live fight, as pure geometry (no THREE, no DOM). A zone is the shape an
// attack will hit when it lands: drawn on the ground while it winds up, tested at its impact.
//
// Shapes (x, z = the anchor; dir = yaw in radians, atan2(dx, dz), so dir 0 points along +Z):
//   circle  { r }                  everything within r of (x, z)
//   cone    { r, angle }           within r of (x, z) and within angle/2 of dir (a breath, a sweep)
//   strip   { length, width }      a lane from (x, z) along dir: 0..length ahead, width/2 to each side (a charge)
//   bolt    { r, vx, vz }          a moving circle (a projectile); advance() moves it
// contains(zone, point, pad) tests a point; pad grows the shape (a body radius).

const wrap = (a) => ((((a + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;

export function contains(z, p, pad = 0) {
  const dx = p.x - z.x;
  const dz = p.z - z.z;
  switch (z.shape) {
    case 'circle':
    case 'bolt':
      return Math.hypot(dx, dz) <= z.r + pad;
    case 'cone': {
      const d = Math.hypot(dx, dz);
      if (d > z.r + pad) return false;
      if (d <= pad) return true;
      // The angular half-width grows by the pad at that distance, so a body touching the edge counts.
      return Math.abs(wrap(Math.atan2(dx, dz) - z.dir)) <= z.angle / 2 + Math.asin(Math.min(1, pad / d));
    }
    case 'strip': {
      const ux = Math.sin(z.dir);
      const uz = Math.cos(z.dir);
      const along = dx * ux + dz * uz;
      const across = Math.abs(dx * uz - dz * ux);
      return along >= -pad && along <= z.length + pad && across <= z.width / 2 + pad;
    }
    default:
      return false;
  }
}

/** Moves a bolt by its velocity; returns the distance travelled. */
export function advance(z, dt) {
  if (z.shape !== 'bolt') return 0;
  z.x += z.vx * dt;
  z.z += z.vz * dt;
  return Math.hypot(z.vx, z.vz) * dt;
}

/** The yaw from a to b (atan2(dx, dz)), the convention every zone's dir uses. */
export const yawTo = (a, b) => Math.atan2(b.x - a.x, b.z - a.z);

/** Shortest signed difference between two yaws. */
export const yawDiff = (a, b) => wrap(a - b);

/** The point a zone is "about": its anchor, or a strip's middle (for cameras and HUD). */
export function centre(z) {
  if (z.shape === 'strip') return { x: z.x + Math.sin(z.dir) * z.length * 0.5, z: z.z + Math.cos(z.dir) * z.length * 0.5 };
  return { x: z.x, z: z.z };
}

/** A radius that encloses the zone around centre(z) (for framing). */
export function extent(z) {
  if (z.shape === 'strip') return Math.hypot(z.length * 0.5, z.width * 0.5);
  return z.r ?? 0;
}
