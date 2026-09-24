// Solid-world test for creatures (HANDOFF E5). Creatures move on the heightfield by hand, not as
// physics bodies, so without this they walked through houses, pillars and gate walls. A short
// horizontal ray at knee height against the static colliders: a hit on a steep face (a wall,
// not the ground's own slope) within the step plus a margin means blocked.
import cfg from '../../data/behaviour.json';

const O = cfg.obstacles;
const origin = { x: 0, y: 0, z: 0 };
const dir = { x: 0, y: 0, z: 0 };

/** True if moving `step` metres from (x, z) along heading (radians, +Z forward) hits a wall. */
export function blocked(physics, field, x, z, heading, step) {
  if (!physics) return false;
  origin.x = x;
  origin.y = field.heightAt(x, z) + O.rayHeight;
  origin.z = z;
  dir.x = Math.sin(heading);
  dir.y = 0;
  dir.z = Math.cos(heading);
  const hit = physics.ray(origin, dir, step + O.margin);
  return !!hit && Math.abs(hit.normal.y) < O.wallNormalY;
}
