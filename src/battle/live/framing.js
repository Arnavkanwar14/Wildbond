// The live fight's camera framing, as a pure function. OWNER: the controls agent (with data/live-camera.json).
//
// frame(s, cfg, dt) -> { yaw, pitch, distance } or null (null = keep today's behaviour in liveMode.frame()).
//   s = { apprentice: {x,z}, ally: {x,z,rad}, foe: {x,z,rad}, zones: F.view().zones,
//         cam: { yaw, pitch, distance }, lookAgo: seconds since the mouse last turned the camera,
//         reduced: the "reduced camera motion" setting, view: optional { fov, aspect, shoulderHeight } }
//   cfg = data/live-camera.json
// Yaw follows the follow camera's convention (src/actors/followCamera.js): the camera sits at
// focus + (sin yaw cos pitch, sin pitch, cos yaw cos pitch) x distance, focus = the apprentice's
// shoulder, and looks at the focus, so the apprentice is always at the centre of the screen.
//
// The rule: try cfg.yaw.samples yaws round the circle (and the current one) at the wanted distance
// and pitch; project the apprentice, both fighters and every foe zone the way the camera will see
// them; score each yaw (off screen, your creature or the foe behind the apprentice's on-screen box,
// turning away from the current yaw, the fight not ahead); ease toward the cheapest - not at all
// inside a deadband, fast when the current yaw is clearly bad, never above a speed cap. Distance grows
// with the spread of everything in frame, pitch rises a little with distance. Terrain collision is
// left to the follow camera, which still runs afterwards. The mouse always wins: while lookAgo is
// under cfg.after, return null.
import { centre, extent, yawDiff } from './zones.js';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const ease = (from, to, rate, dt) => from + (to - from) * (1 - Math.exp(-rate * dt));

/** A camera placed as the follow camera places it, ready to project world points to NDC. */
export function cameraAt(at, yaw, pitch, distance, V) {
  const cp = Math.cos(pitch), sp = Math.sin(pitch), cy = Math.cos(yaw), sy = Math.sin(yaw);
  const focus = { x: at.x, y: (at.y ?? 0) + V.shoulderHeight, z: at.z };
  const pos = { x: focus.x + sy * cp * distance, y: focus.y + sp * distance, z: focus.z + cy * cp * distance };
  return lookFrom(pos, focus, V);
}

/** A pinhole camera at `pos` looking at `focus` (three.js lookAt with world up). */
export function lookFrom(pos, focus, V) {
  let fx = focus.x - pos.x, fy = focus.y - pos.y, fz = focus.z - pos.z;
  const fl = Math.hypot(fx, fy, fz) || 1; fx /= fl; fy /= fl; fz /= fl;
  // right = forward x up(0,1,0), up = right x forward
  let rx = -fz, rz = fx; const rl = Math.hypot(rx, rz) || 1; rx /= rl; rz /= rl;
  const ux = -rz * fy, uy = rz * fx - rx * fz, uz = rx * fy;
  const ty = Math.tan((V.fov * Math.PI) / 360), tx = ty * V.aspect;
  return {
    pos,
    /** NDC of a world point: x, y in -1..1 on screen; depth along the view (<= 0 behind the camera). */
    project(p) {
      const dx = p.x - pos.x, dy = (p.y ?? 0) - pos.y, dz = p.z - pos.z;
      const depth = dx * fx + dy * fy + dz * fz;
      const d = Math.max(depth, 1e-4);
      return { x: (dx * rx + dz * rz) / (d * tx), y: (dx * ux + dy * uy + dz * uz) / (d * ty), depth };
    },
    /** The screen box of an upright body (a cylinder of radius r, height h, standing at p). */
    box(p, r, h) {
      const fh = Math.hypot(fx, fz) || 1, hx = fx / fh, hz = fz / fh;
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, depth = Infinity;
      for (const a of [-1, 1]) for (const b of [-1, 1]) for (const y of [0, h]) {
        const q = this.project({ x: p.x + a * r * rx + b * r * hx, y: (p.y ?? 0) + y, z: p.z + a * r * rz + b * r * hz });
        x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y); depth = Math.min(depth, q.depth);
      }
      return { x0, x1, y0, y1, depth, mid: this.project({ x: p.x, y: (p.y ?? 0) + h / 2, z: p.z }) };
    },
  };
}

/** Share of box a's area that box b covers. */
export function overlap(a, b) {
  const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
  const h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  if (w <= 0 || h <= 0) return 0;
  return (w * h) / Math.max(1e-9, (a.x1 - a.x0) * (a.y1 - a.y0));
}

/** How far a projected point lies outside the screen shrunk by `margin` (0 = inside); behind the camera costs `behind`. */
const outside = (q, margin, behind) => (q.depth <= 0 ? behind : Math.max(0, Math.abs(q.x) - (1 - margin)) + Math.max(0, Math.abs(q.y) - (1 - margin)));

export function frame(s, cfg, dt) {
  if (!cfg?.yaw || s.lookAgo < cfg.after) return null;
  const V = { ...cfg.view, ...s.view };
  const B = cfg.bodies, W = cfg.weights;
  const A = s.apprentice;
  const threats = (s.zones ?? []).filter((z) => z.owner === 'foe').map((z) => ({ c: centre(z), e: extent(z) }));

  // Distance by the spread of everything that must be in frame, measured from the apprentice (the camera's focus).
  let spread = Math.max(Math.hypot(s.ally.x - A.x, s.ally.z - A.z), Math.hypot(s.foe.x - A.x, s.foe.z - A.z) + s.foe.rad);
  for (const t of threats) spread = Math.max(spread, Math.hypot(t.c.x - A.x, t.c.z - A.z) + t.e * cfg.distance.zoneShare);
  const D = cfg.distance;
  const distance = clamp(D.base + D.perSpread * Math.max(0, spread - D.from), D.min, D.max);
  const P = cfg.pitch;
  const pitch = clamp(P.base + P.perDistance * (distance - D.base), P.min, P.max);

  // The camera prefers this point ahead of the apprentice: the foe, drawn aheadAlly of the way toward your creature.
  const k = cfg.aheadAlly;
  const mid = { x: s.foe.x + (s.ally.x - s.foe.x) * k, z: s.foe.z + (s.ally.z - s.foe.z) * k };
  const behind = Math.atan2(A.x - mid.x, A.z - mid.z);
  const cost = (yaw) => {
    const cam = cameraAt(A, yaw, pitch, distance, V);
    const me = cam.box(A, B.apprenticeRadius + B.coverPad, B.apprenticeHeight);
    const ally = cam.box(s.ally, s.ally.rad, B.allyHeight);
    const foe = cam.box(s.foe, s.foe.rad, B.foeHeight);
    let c = W.offscreen * (outside(ally.mid, cfg.margin.fighters, W.behindCamera) + outside(foe.mid, cfg.margin.fighters, W.behindCamera));
    for (const t of threats) c += W.zoneOffscreen * outside(cam.project({ x: t.c.x, y: 0, z: t.c.z }), cfg.margin.zones, W.behindCamera);
    if (ally.depth > me.depth) c += W.cover * overlap(ally, me);
    if (foe.depth > me.depth) c += W.foeCover * overlap(foe, me);
    // Your creature on the far side of the (scaled-up) foe, on one line with the camera: it vanishes behind it.
    if (ally.depth > foe.depth) c += (W.allyBehindFoe ?? 0) * overlap(ally, foe);
    c += W.turn * Math.abs(yawDiff(yaw, s.cam.yaw)) + W.ahead * Math.abs(yawDiff(yaw, behind));
    return c;
  };
  const here = cost(s.cam.yaw);
  let best = s.cam.yaw, bestCost = here;
  // Candidates on a ring anchored to 'behind', so a settled camera sits still on one of them.
  for (let i = 0; i < cfg.yaw.samples; i += 1) {
    const yaw = behind + (2 * Math.PI * i) / cfg.yaw.samples;
    const c = cost(yaw);
    if (c < bestCost) { best = yaw; bestCost = c; }
  }

  // A yaw that is clearly worse than the best (your creature about to vanish behind him, a fighter
  // leaving the screen) turns at the urgent rate; small improvements ease in slowly.
  const R = s.reduced ? cfg.rates.reduced : cfg.rates.normal;
  const urgent = here - bestCost > cfg.urgentGap;
  const turn = yawDiff(best, s.cam.yaw);
  // A small, non-urgent correction is left alone (deadband, rad), so the camera does not wobble.
  const rate = urgent ? R.urgentYaw : Math.abs(turn) < cfg.yaw.deadband ? 0 : R.yaw;
  return {
    // Never faster than maxYaw (deg/s): an urgent swing still reads as a camera move, not a cut.
    yaw: s.cam.yaw + clamp(turn * (1 - Math.exp(-rate * dt)), (-R.maxYaw * Math.PI * dt) / 180, (R.maxYaw * Math.PI * dt) / 180),
    pitch: ease(s.cam.pitch, pitch, R.pitch, dt),
    distance: ease(s.cam.distance, distance, R.distance, dt),
  };
}
