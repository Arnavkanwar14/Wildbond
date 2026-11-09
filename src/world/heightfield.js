// Hearthvale's shape, computed from data/hearthvale.json.
//
// Pure data: no three.js, no physics. It returns heights, ground-material weights and a zone
// map on a regular grid, plus samplers. The render mesh, the physics heightfield, grass
// placement and creature spawns all read from this one object, so they can never disagree
// about where the ground is.
import { createNoise, smoothstep, lerp } from './noise.js';

export const SPLAT = ['grass', 'meadow', 'forest', 'rock', 'sand', 'road'];
const CH = Object.fromEntries(SPLAT.map((n, i) => [n, i]));

/** Distance from p to segment ab, plus the parameter t along it. */
function segmentDistance(px, pz, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / len2));
  const cx = ax + dx * t;
  const cz = az + dz * t;
  return { d: Math.hypot(px - cx, pz - cz), t };
}

/** Distance to a polyline and the fraction along its whole length (0 at the first point). */
export function polylineDistance(px, pz, points) {
  let best = Infinity;
  let along = 0;
  let travelled = 0;
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    total += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  }
  for (let i = 1; i < points.length; i += 1) {
    const [ax, az] = points[i - 1];
    const [bx, bz] = points[i];
    const seg = Math.hypot(bx - ax, bz - az);
    const { d, t } = segmentDistance(px, pz, ax, az, bx, bz);
    if (d < best) { best = d; along = (travelled + seg * t) / total; }
    travelled += seg;
  }
  return { d: best, along };
}

/** 1 inside the ellipse, easing to 0 over `falloff` metres outside it. */
function ellipseWeight(x, z, zone) {
  const [cx, cz] = zone.centre;
  const [rx, rz] = zone.radius;
  const nx = (x - cx) / rx;
  const nz = (z - cz) / rz;
  const r = Math.hypot(nx, nz);
  if (r <= 1) return 1;
  // Convert the overshoot back to metres along the ray, so falloff is a real distance.
  const metres = (r - 1) * Math.min(rx, rz);
  return 1 - smoothstep(0, zone.falloff, metres);
}

/**
 * @param cfg data/hearthvale.json
 * @param pre grids already computed by an earlier call (heights, splat, zoneIndex, riverMask) -
 *   the boot worker (src/world/genWorker.js) runs the heavy loops and the main thread rebuilds
 *   only the samplers over the transferred arrays.
 */
export function buildHeightfield(cfg, pre = null) {
  const noise = createNoise(cfg.seed);
  const zoneNoise = createNoise(cfg.seed + 101);
  const half = cfg.size / 2;
  const seg = cfg.renderSegments;
  const verts = seg + 1;
  const step = cfg.size / seg;

  const heights = pre?.heights ?? new Float32Array(verts * verts);
  const splat = pre?.splat ?? new Float32Array(verts * verts * SPLAT.length);
  const zoneIndex = pre?.zoneIndex ?? new Uint8Array(verts * verts);   // 0 = wilds, i + 1 = cfg.zones[i]
  const riverMask = pre?.riverMask ?? new Float32Array(verts * verts);

  const zones = cfg.zones;
  const river = cfg.river;

  // Road heights are flattened toward the terrain's own height along the road's centre line,
  // so roads sit into the land instead of cutting a level shelf through hills.
  const rawHeight = (x, z) => {
    const b = cfg.base;
    let h = b.height
      + noise.fbm(x * b.rollScale, z * b.rollScale, 4) * b.rollAmp
      + noise.fbm(x * b.detailScale, z * b.detailScale, 3) * b.detailAmp;

    // The valley rim: mountains that rise toward the map edge and enclose the playable bowl.
    const edge = Math.max(Math.abs(x), Math.abs(z)) / half;
    const round = Math.hypot(x, z) / (half * 1.25);
    const rimT = smoothstep(cfg.rim.start, 1.0, Math.max(edge, round));
    if (rimT > 0) {
      const ridge = noise.ridged(x * cfg.rim.ridgeScale + 40, z * cfg.rim.ridgeScale - 17, 5);
      h += Math.pow(rimT, cfg.rim.power) * (cfg.rim.height + ridge * cfg.rim.ridgeAmp);
    }

    let wSum = 0;
    let zSum = 0;
    for (let i = 0; i < zones.length; i += 1) {
      const zone = zones[i];
      const w = ellipseWeight(x, z, zone);
      if (w <= 0) continue;
      const rs = zone.rollScale || 0.02;
      let zh = zone.height + zoneNoise.fbm(x * rs + i * 13.1, z * rs - i * 7.7, 4) * zone.roll;
      if (zone.rise) {
        const [tx, tz] = zone.rise.towards;
        const full = Math.hypot(zone.centre[0] - tx, zone.centre[1] - tz) + Math.max(...zone.radius);
        const near = 1 - Math.min(1, Math.hypot(x - tx, z - tz) / full);
        zh += zone.rise.amount * near * near;
      }
      if (zone.terrace) {
        // Soft terraces: a flat tread, then a steep riser. Reads as cliffs, still walkable in places.
        const s = zone.terrace;
        const k = Math.floor(zh / s);
        const f = zh / s - k;
        zh = (k + smoothstep(0.72, 0.98, f)) * s;
      }
      wSum += w;
      zSum += w * zh;
    }
    if (wSum > 0) {
      const zoneHeight = zSum / wSum;
      h = lerp(h, zoneHeight, Math.min(1, wSum));
    }

    const c = cfg.chasm;
    if (c) {
      const nx = (x - c.centre[0]) / c.radius[0];
      const nz = (z - c.centre[1]) / c.radius[1];
      const r = Math.hypot(nx, nz);
      const metres = Math.max(0, (r - 1) * Math.min(...c.radius));
      h -= c.depth * (1 - smoothstep(0, c.falloff, metres)) * (r <= 1 ? 1 : 1);
    }
    return h;
  };

  // Sample the river's centre line once so the water surface falls steadily downstream.
  const riverProfile = river.points.map(([x, z]) => rawHeight(x, z));
  for (let i = 1; i < riverProfile.length; i += 1) {
    riverProfile[i] = Math.min(riverProfile[i], riverProfile[i - 1] - 0.15);
  }
  const riverBedAt = (along) => {
    const f = along * (riverProfile.length - 1);
    const i = Math.min(riverProfile.length - 2, Math.floor(f));
    return lerp(riverProfile[i], riverProfile[i + 1], f - i) - river.depth;
  };

  // Where a road's centre line crosses the river's: the ford points.
  const ford = cfg.river.ford;
  const fords = [];
  if (ford) {
    const cross = (p1, p2, p3, p4) => {
      const den = (p1[0] - p2[0]) * (p3[1] - p4[1]) - (p1[1] - p2[1]) * (p3[0] - p4[0]);
      if (Math.abs(den) < 1e-9) return null;
      const t = ((p1[0] - p3[0]) * (p3[1] - p4[1]) - (p1[1] - p3[1]) * (p3[0] - p4[0])) / den;
      const u = ((p1[0] - p3[0]) * (p1[1] - p2[1]) - (p1[1] - p3[1]) * (p1[0] - p2[0])) / den;
      return t < 0 || t > 1 || u < 0 || u > 1 ? null : [p1[0] + t * (p2[0] - p1[0]), p1[1] + t * (p2[1] - p1[1])];
    };
    for (const road of cfg.roads) {
      for (let i = 0; i < road.points.length - 1; i += 1) {
        for (let j = 0; j < river.points.length - 1; j += 1) {
          const at = cross(road.points[i], road.points[i + 1], river.points[j], river.points[j + 1]);
          if (at) fords.push(at);
        }
      }
    }
  }

  const roadCentre = cfg.roads.map((road) => road.points.map(([x, z]) => rawHeight(x, z)));
  const plazas = (cfg.plazas || []).map((pl) => ({ ...pl, height: rawHeight(pl.centre[0], pl.centre[1]) }));

  if (!pre) {
  for (let row = 0; row < verts; row += 1) {
    const z = -half + row * step;
    for (let col = 0; col < verts; col += 1) {
      const x = -half + col * step;
      const idx = row * verts + col;
      let h = rawHeight(x, z);
      const w = new Float32Array(SPLAT.length);

      // Zone ownership and ground material.
      let bestZone = 0;
      let bestW = 0.35;
      let zoneTotal = 0;
      for (let i = 0; i < zones.length; i += 1) {
        const zw = ellipseWeight(x, z, zones[i]);
        if (zw <= 0) continue;
        w[CH[zones[i].splat]] += zw;
        zoneTotal += zw;
        if (zw > bestW) { bestW = zw; bestZone = i + 1; }
      }
      w[CH.grass] += Math.max(0, 1 - zoneTotal);

      // Roads: blend toward the local centre-line height, paint dirt.
      for (let r = 0; r < cfg.roads.length; r += 1) {
        const road = cfg.roads[r];
        const { d, along } = polylineDistance(x, z, road.points);
        if (d > road.halfWidth + 3) continue;
        const k = 1 - smoothstep(road.halfWidth * 0.6, road.halfWidth + 3, d);
        const prof = roadCentre[r];
        const f = along * (prof.length - 1);
        const i = Math.min(prof.length - 2, Math.floor(f));
        const centreH = lerp(prof[i], prof[i + 1], f - i);
        h = lerp(h, centreH, k * road.flatten);
        w[CH.road] += k * 2.2;
      }

      // Plazas: a level, packed-dirt disc - the village square.
      for (const pl of plazas) {
        const d = Math.hypot(x - pl.centre[0], z - pl.centre[1]);
        if (d > pl.radius + 5) continue;
        const k = 1 - smoothstep(pl.radius * 0.7, pl.radius + 5, d);
        h = lerp(h, pl.height, k * pl.flatten);
        w[CH.road] += k * 3;
      }

      // The river: carve a bed that follows the downstream profile, sand the banks.
      const { d: rd, along: ra } = polylineDistance(x, z, river.points);
      if (rd < river.halfWidth + river.bank) {
        let bed = riverBedAt(ra);
        // A ford where a road meets the water: the bed rises to a shallow bar you can wade,
        // which is what makes the stepping stones there stand proud (src/world/scatter.js).
        if (ford) {
          for (const c of fords) {
            const near = 1 - smoothstep(ford.radius * 0.45, ford.radius, Math.hypot(x - c[0], z - c[1]));
            if (near > 0) bed = lerp(bed, riverSurfaceAt(ra) - ford.depth, near);
          }
        }
        const k = 1 - smoothstep(river.halfWidth * 0.5, river.halfWidth + river.bank, rd);
        h = lerp(h, Math.min(h, bed), k);
        const sand = 1 - smoothstep(river.halfWidth, river.halfWidth + river.sandWidth, rd);
        w[CH.sand] += sand * 2.5;
        riverMask[idx] = 1 - smoothstep(river.halfWidth - 1, river.halfWidth + 1, rd);
      }

      heights[idx] = h;
      zoneIndex[idx] = bestZone;
      let sum = 0;
      for (let c = 0; c < SPLAT.length; c += 1) sum += w[c];
      for (let c = 0; c < SPLAT.length; c += 1) splat[idx * SPLAT.length + c] = w[c] / (sum || 1);
    }
  }

  // Steep ground becomes rock regardless of zone - cliffs should look like cliffs.
  for (let row = 1; row < seg; row += 1) {
    for (let col = 1; col < seg; col += 1) {
      const idx = row * verts + col;
      const gx = (heights[idx + 1] - heights[idx - 1]) / (2 * step);
      const gz = (heights[idx + verts] - heights[idx - verts]) / (2 * step);
      const slope = Math.hypot(gx, gz);
      const rock = smoothstep(0.55, 1.1, slope);
      if (rock <= 0) continue;
      const base = idx * SPLAT.length;
      for (let c = 0; c < SPLAT.length; c += 1) splat[base + c] *= 1 - rock;
      splat[base + CH.rock] += rock;
    }
  }
  }

  const clampIndex = (v) => Math.max(0, Math.min(seg, v));

  function heightAt(x, z) {
    const fx = (x + half) / step;
    const fz = (z + half) / step;
    const c0 = clampIndex(Math.floor(fx));
    const r0 = clampIndex(Math.floor(fz));
    const c1 = clampIndex(c0 + 1);
    const r1 = clampIndex(r0 + 1);
    const tx = Math.min(1, Math.max(0, fx - c0));
    const tz = Math.min(1, Math.max(0, fz - r0));
    const h00 = heights[r0 * verts + c0];
    const h10 = heights[r0 * verts + c1];
    const h01 = heights[r1 * verts + c0];
    const h11 = heights[r1 * verts + c1];
    return lerp(lerp(h00, h10, tx), lerp(h01, h11, tx), tz);
  }

  function zoneAt(x, z) {
    const col = clampIndex(Math.round((x + half) / step));
    const row = clampIndex(Math.round((z + half) / step));
    const i = zoneIndex[row * verts + col];
    return i === 0 ? null : zones[i - 1];
  }

  function splatAt(x, z) {
    const col = clampIndex(Math.round((x + half) / step));
    const row = clampIndex(Math.round((z + half) / step));
    const base = (row * verts + col) * SPLAT.length;
    const out = {};
    SPLAT.forEach((name, c) => { out[name] = splat[base + c]; });
    return out;
  }

  function normalAt(x, z) {
    const e = step;
    const hx = heightAt(x + e, z) - heightAt(x - e, z);
    const hz = heightAt(x, z + e) - heightAt(x, z - e);
    const nx = -hx;
    const ny = 2 * e;
    const nz = -hz;
    const len = Math.hypot(nx, ny, nz);
    return { x: nx / len, y: ny / len, z: nz / len };
  }

  /** The water surface height at a river point, for the water mesh. */
  function riverSurfaceAt(along) {
    return riverBedAt(along) + river.waterDepth;
  }

  /** Heights resampled for the physics world, which runs at a coarser grid. */
  function resample(segments) {
    const v = segments + 1;
    const out = new Float32Array(v * v);
    const s = cfg.size / segments;
    for (let r = 0; r < v; r += 1) {
      for (let c = 0; c < v; c += 1) out[r * v + c] = heightAt(-half + c * s, -half + r * s);
    }
    return out;
  }

  return {
    cfg, size: cfg.size, half, segments: seg, verts, step,
    heights, splat, zoneIndex, riverMask,
    heightAt, zoneAt, splatAt, normalAt, riverSurfaceAt, resample,
  };
}
