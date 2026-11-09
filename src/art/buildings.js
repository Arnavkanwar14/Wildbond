// Emberwick's architecture, generated. Timber-framed plaster on a stone plinth, gabled
// thatch or clay-tile roofs, chimneys, shuttered windows, jettied upper storeys on the big
// houses. Every piece carries a `surface` id so one shader can texture the whole village.
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const SURFACE = { plaster: 0, timber: 1, stone: 2, thatch: 3, tile: 4, window: 5, door: 6, iron: 7, seal: 8 };

/** Collects pieces in building-local space, each tagged with a surface and colour. */
export class Kit {
  constructor(colors) {
    this.colors = colors;
    this.pieces = [];
  }

  /** Adds a piece. `hex` overrides the surface's colour (flowers, cloth) but keeps its pattern. */
  push(geo, surface, hex = null) {
    geo.deleteAttribute('uv');
    if (!geo.index) geo.setIndex(Array.from({ length: geo.attributes.position.count }, (_, i) => i));
    const count = geo.attributes.position.count;
    const c = new THREE.Color(hex ?? this.colors[surface]);
    const colors = new Float32Array(count * 3);
    const ids = new Float32Array(count);
    for (let i = 0; i < count; i += 1) {
      colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
      ids[i] = SURFACE[surface] ?? SURFACE.plaster;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('surface', new THREE.BufferAttribute(ids, 1));
    this.pieces.push(geo);
    return geo;
  }

  box(surface, w, h, d, x, y, z, { rx = 0, ry = 0, rz = 0 } = {}) {
    const g = new THREE.BoxGeometry(w, h, d);
    g.rotateX(rx); g.rotateY(ry); g.rotateZ(rz);
    g.translate(x, y, z);
    return this.push(g, surface);
  }

  cylinder(surface, rTop, rBottom, h, x, y, z, radial = 10, { rx = 0, rz = 0 } = {}) {
    const g = new THREE.CylinderGeometry(rTop, rBottom, h, radial);
    g.rotateX(rx); g.rotateZ(rz);
    g.translate(x, y, z);
    return this.push(g, surface);
  }

  /** A triangle gable, facing +X when side = 1 and -X when side = -1. */
  gable(surface, depth, rise, x, y, side) {
    const g = new THREE.BufferGeometry();
    const p = side > 0
      ? [x, y, -depth / 2, x, y, depth / 2, x, y + rise, 0]
      : [x, y, depth / 2, x, y, -depth / 2, x, y + rise, 0];
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setIndex([0, 2, 1]);
    g.computeVertexNormals();
    return this.push(g, surface);
  }

  merge() { return mergeGeometries(this.pieces, false); }
}

const range = (r, a, b) => a + r() * (b - a);

/**
 * One building in local space: front door toward +Z, ground floor at y = 0.
 * Returns the geometry plus its footprint half-extents and world-relative extras.
 */
/**
 * @param plinthDepth how far below the floor the stone plinth reaches (m).
 * @param house emberwick.json `house`: plinth top, door treads, lodge porch posts.
 */
export function buildHouse(spec, r, colors, plinthDepth, house) {
  const kit = new Kit(colors);
  const [w, d] = spec.size;
  const storeyH = spec.kind === 'barn' ? 4.6 : 3.0;
  const storeys = spec.storeys;
  const wallTop = storeyH * storeys;
  const jetty = storeys > 1 && spec.kind !== 'mill' ? 0.35 : 0;

  // Stone plinth, deep enough to meet the ground on a slope.
  const top = house.plinthTop;
  kit.box('stone', w + 0.4, plinthDepth + top, d + 0.4, 0, (top - plinthDepth) / 2, 0);

  for (let s = 0; s < storeys; s += 1) {
    const grow = s > 0 ? jetty * 2 : 0;
    const sw = w + grow;
    const sd = d + grow;
    const y0 = s * storeyH;
    kit.box('plaster', sw, storeyH, sd, 0, y0 + storeyH / 2, 0);
    // Frame: corner posts, a sill and a head beam on every face.
    for (const [cx, cz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      kit.box('timber', 0.24, storeyH, 0.24, (cx * sw) / 2, y0 + storeyH / 2, (cz * sd) / 2);
    }
    for (const face of [-1, 1]) {
      kit.box('timber', sw + 0.3, 0.22, 0.2, 0, y0 + 0.11, (face * sd) / 2 + face * 0.02);
      kit.box('timber', sw + 0.3, 0.22, 0.2, 0, y0 + storeyH - 0.11, (face * sd) / 2 + face * 0.02);
      kit.box('timber', 0.2, 0.22, sd + 0.3, (face * sw) / 2 + face * 0.02, y0 + storeyH - 0.11, 0);
      // Diagonal braces on the long faces - the detail that makes it read as timber-framed.
      const brace = Math.hypot(sw * 0.3, storeyH * 0.8);
      const angle = Math.atan2(storeyH * 0.8, sw * 0.3);
      for (const bx of [-1, 1]) {
        kit.box('timber', brace, 0.16, 0.12, bx * sw * 0.3, y0 + storeyH / 2, (face * sd) / 2 + face * 0.05, { rz: bx * angle * face });
      }
    }
    // Windows: two per long face per storey, with shutters.
    const winY = y0 + storeyH * 0.58;
    for (const face of [-1, 1]) {
      for (const wx of [-0.28, 0.28]) {
        if (s === 0 && face === 1 && Math.abs(wx) < 0.3 && spec.kind !== 'mill') continue;   // door goes here
        const x = wx * sw;
        const z = (face * sd) / 2 + face * 0.04;
        kit.box('timber', 1.05, 1.05, 0.1, x, winY, z);
        kit.box('window', 0.78, 0.8, 0.12, x, winY, z + face * 0.02);
        kit.box('timber', 0.34, 0.9, 0.06, x - 0.62, winY, z + face * 0.04, { ry: face * 0.35 });
        kit.box('timber', 0.34, 0.9, 0.06, x + 0.62, winY, z + face * 0.04, { ry: -face * 0.35 });
      }
    }
  }

  // Front door, centred on the +Z face.
  const doorW = spec.kind === 'barn' ? 3.2 : 1.2;
  const doorH = spec.kind === 'barn' ? 3.4 : 2.2;
  // It stands on the plinth (whose ledge would otherwise hide its foot), with stone treads
  // stepping down from the plinth's face; each tread reaches down to the plinth's foot.
  kit.box('timber', doorW + 0.3, doorH + 0.2, 0.14, 0, top + doorH / 2 + 0.05, d / 2 + 0.05);
  kit.box('door', doorW, doorH, 0.16, 0, top + doorH / 2, d / 2 + 0.08);
  for (let i = 0; i < house.treads; i += 1) {
    const y = top * (1 - i / house.treads);
    const z0 = d / 2 + 0.2 + i * house.treadDepth;
    kit.box('stone', doorW + 0.6 - i * 0.1, y + plinthDepth, house.treadDepth, 0, (y - plinthDepth) / 2, z0 + house.treadDepth / 2);
  }

  // Gabled roof along X, with overhang. Thatch sits thicker and softer than tile.
  const topW = w + jetty * 2;
  const topD = d + jetty * 2;
  const overhang = spec.roof === 'thatch' ? 0.75 : 0.5;
  const pitch = spec.roof === 'thatch' ? 0.95 : 0.75;
  const rise = (topD / 2 + overhang) * pitch;
  const slab = Math.hypot(topD / 2 + overhang, rise);
  const angle = Math.atan2(rise, topD / 2 + overhang);
  const thick = spec.roof === 'thatch' ? 0.45 : 0.2;
  for (const side of [-1, 1]) {
    kit.box(spec.roof, topW + overhang * 2, thick, slab, 0, wallTop + rise / 2 + thick * 0.3, (side * (topD / 2 + overhang)) / 2, { rx: side * angle });
  }
  kit.box('timber', topW + overhang * 2 + 0.1, 0.24, 0.24, 0, wallTop + rise + 0.05, 0);
  for (const side of [-1, 1]) kit.gable('plaster', topD, rise * 0.92, (side * topW) / 2, wallTop, side);

  // Chimney through the roof, off-centre.
  const chimX = (r() < 0.5 ? -1 : 1) * topW * 0.28;
  kit.box('stone', 0.9, rise + 2.2, 0.9, chimX, wallTop + (rise + 2.2) / 2, -topD * 0.12);
  kit.box('stone', 1.1, 0.25, 1.1, chimX, wallTop + rise + 2.25, -topD * 0.12);

  // Kind-specific character.
  const extras = { chimney: { x: chimX, y: wallTop + rise + 2.4, z: -topD * 0.12 } };
  if (spec.kind === 'inn') {
    kit.box('timber', 0.18, 3.4, 0.18, w / 2 + 1.2, 1.7, d / 2 + 0.6);
    kit.box('timber', 1.6, 0.14, 0.14, w / 2 + 0.55, 3.2, d / 2 + 0.6);
    kit.box('door', 1.1, 0.75, 0.08, w / 2 + 0.55, 2.7, d / 2 + 0.6);
  }
  if (spec.kind === 'lodge') {
    // A porch roof over the door and the warden's seal above it.
    // Posts at the roof's corners, clear of the walk to the door; they reach the plinth's foot.
    const [px, pz] = house.porchPost;
    kit.box('timber', 0.22, 2.6 + plinthDepth, 0.22, -px, (2.6 - plinthDepth) / 2, d / 2 + pz);
    kit.box('timber', 0.22, 2.6 + plinthDepth, 0.22, px, (2.6 - plinthDepth) / 2, d / 2 + pz);
    kit.box('tile', 4.2, 0.18, 2.6, 0, 2.75, d / 2 + 1.0, { rx: -0.25 });
    const seal = new THREE.TorusGeometry(0.55, 0.07, 8, 28);
    seal.translate(0, 3.9, d / 2 + 0.12);
    kit.push(seal, 'seal');
  }
  if (spec.wheel) {
    extras.wheel = { x: spec.wheel === 'west' ? -w / 2 - 0.9 : w / 2 + 0.9, y: 1.6, z: 0, radius: 2.4 };
  }

  return {
    geometry: kit.merge(),
    footprint: { hw: topW / 2 + overhang * 0.6, hd: topD / 2 + overhang * 0.6, height: wallTop + rise },
    body: { hw: w / 2 + 0.2, hd: d / 2 + 0.2, height: wallTop + rise * 0.6 },
    extras,
  };
}

/** A mill wheel: rim, spokes and paddles, built around the X axis so it turns in place. */
export function buildWheel(radius, colors) {
  const kit = new Kit(colors);
  const rim = new THREE.TorusGeometry(radius, 0.12, 8, 32);
  rim.rotateY(Math.PI / 2);
  kit.push(rim, 'timber');
  const hub = new THREE.CylinderGeometry(0.3, 0.3, 0.9, 12);
  hub.rotateZ(Math.PI / 2);
  kit.push(hub, 'iron');
  for (let i = 0; i < 10; i += 1) {
    const a = (i / 10) * Math.PI * 2;
    const spoke = new THREE.BoxGeometry(0.12, radius * 2, 0.12);
    spoke.rotateX(a);
    kit.push(spoke, 'timber');
    const paddle = new THREE.BoxGeometry(0.9, 0.08, 0.7);
    paddle.rotateX(a);
    paddle.translate(0, Math.cos(a) * radius, Math.sin(a) * radius);
    kit.push(paddle, 'timber');
  }
  return kit.merge();
}

/** Props: the hearth, the waystone, lamp posts, and fence runs. */
export function buildHearth(colors) {
  const kit = new Kit(colors);
  for (let i = 0; i < 12; i += 1) {
    const a = (i / 12) * Math.PI * 2;
    kit.box('stone', 0.7, 0.45, 0.5, Math.cos(a) * 1.5, 0.2, Math.sin(a) * 1.5, { ry: -a });
  }
  for (let i = 0; i < 5; i += 1) {
    const a = (i / 5) * Math.PI * 2;
    kit.box('timber', 1.6, 0.22, 0.22, Math.cos(a) * 0.35, 0.25 + i * 0.03, Math.sin(a) * 0.35, { ry: a, rz: 0.2 });
  }
  return kit.merge();
}

export function buildWaystone(colors) {
  const kit = new Kit(colors);
  const profile = [[0.001, 0], [0.75, 0], [0.8, 0.3], [0.55, 0.5], [0.5, 2.1], [0.42, 2.6], [0.2, 2.9], [0.001, 2.95]];
  const stone = new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), 7);
  kit.push(stone, 'stone');
  const ring = new THREE.TorusGeometry(0.38, 0.05, 8, 28);
  ring.translate(0, 1.75, 0.5);
  kit.push(ring, 'seal');
  const ring2 = ring.clone();
  ring2.rotateY(Math.PI);
  kit.push(ring2, 'seal');
  return kit.merge();
}

export function buildLamp(colors) {
  const kit = new Kit(colors);
  kit.box('timber', 0.18, 3.2, 0.18, 0, 1.6, 0);
  kit.box('timber', 0.9, 0.14, 0.14, 0.38, 3.05, 0);
  kit.box('iron', 0.34, 0.08, 0.34, 0.75, 2.86, 0);
  kit.box('window', 0.24, 0.34, 0.24, 0.75, 2.62, 0);
  kit.box('iron', 0.3, 0.06, 0.3, 0.75, 2.43, 0);
  return kit.merge();
}

/** A post-and-rail fence from a to b, following the ground via `groundAt`. */
export function buildFence(a, b, groundAt, colors, r) {
  const kit = new Kit(colors);
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const posts = Math.max(2, Math.round(len / 2.4) + 1);
  const pts = [];
  for (let i = 0; i < posts; i += 1) {
    const t = i / (posts - 1);
    const x = a[0] + (b[0] - a[0]) * t;
    const z = a[1] + (b[1] - a[1]) * t;
    const y = groundAt(x, z);
    pts.push([x, y, z]);
    kit.box('timber', 0.16, 1.3, 0.16, x, y + 0.55, z, { rz: range(r, -0.06, 0.06) });
  }
  for (let i = 1; i < pts.length; i += 1) {
    const [x0, y0, z0] = pts[i - 1];
    const [x1, y1, z1] = pts[i];
    const span = Math.hypot(x1 - x0, z1 - z0);
    const yaw = Math.atan2(x1 - x0, z1 - z0);
    const tilt = Math.atan2(y1 - y0, span);
    for (const h of [0.45, 0.95]) {
      const rail = new THREE.BoxGeometry(0.08, 0.12, span);
      rail.rotateX(-tilt);
      rail.rotateY(yaw);
      rail.translate((x0 + x1) / 2, (y0 + y1) / 2 + h, (z0 + z1) / 2);
      kit.push(rail, 'timber');
    }
  }
  return kit.merge();
}
