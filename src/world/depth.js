// How deep Silverrun is at a point, shared by the apprentice, the companion and wild creatures
// (POLISH2 item 7). The water mesh overhangs the banks (water.json overhang), so a point counts
// as in the river out to halfWidth + overhang; depth is the river surface minus the ground.
import { polylineDistance } from './heightfield.js';
import WATER from '../../data/water.json';

/** { depth, surface } at (x, z): depth 0 and surface -Infinity on dry land. */
export function waterAt(field, x, z) {
  const river = field.cfg.river;
  const { d, along } = polylineDistance(x, z, river.points);
  if (d > river.halfWidth + WATER.overhang) return { depth: 0, surface: -Infinity };
  const surface = field.riverSurfaceAt(along);
  return { depth: Math.max(0, surface - field.heightAt(x, z)), surface };
}

/** The height a body floats at: its feet `float` m under the surface, never below the ground. */
export function floatY(field, x, z, float) {
  const w = waterAt(field, x, z);
  return Math.max(field.heightAt(x, z), w.surface - float);
}
