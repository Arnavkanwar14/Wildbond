// Village clutter (POLISH-PLAN P8 / HANDOFF E1): barrels, crates, sacks, flower tubs, a market
// stall, a notice board and a washing line. Built with the buildings' Kit, so every prop merges
// into the one village mesh and shares its shader - clutter costs no pipelines and one draw.
// Each builder returns { geo, radius } in prop-local space (front toward +Z, ground at y = 0);
// radius > 0 asks for a physics cylinder.
import * as THREE from 'three/webgpu';
import { Kit } from './buildings.js';

export function barrel(colors) {
  const kit = new Kit(colors);
  const staves = new THREE.LatheGeometry([[0.001, 0], [0.26, 0], [0.31, 0.2], [0.33, 0.42], [0.31, 0.64], [0.26, 0.84], [0.001, 0.84]].map(([x, y]) => new THREE.Vector2(x, y)), 12);
  kit.push(staves, 'timber');
  for (const y of [0.14, 0.7]) kit.push(new THREE.TorusGeometry(0.3, 0.018, 4, 16).rotateX(Math.PI / 2).translate(0, y, 0), 'iron');
  return { geo: kit.merge(), radius: 0.34 };
}

export function crate(colors, r) {
  const kit = new Kit(colors);
  const s = 0.5 + r() * 0.25;
  kit.box('timber', s, s, s, 0, s / 2, 0);
  // Darker slats on each face read as planks.
  for (const [w, d, x, z] of [[s + 0.02, 0.05, 0, 0], [0.05, s + 0.02, 0, 0]]) {
    kit.box('door', w, 0.06, d, x, s * 0.5, z);
    kit.box('door', w, 0.06, d, x, s - 0.03, z);
  }
  kit.box('door', s + 0.02, 0.06, s + 0.02, 0, 0.03, 0);
  return { geo: kit.merge(), radius: s * 0.62 };
}

export function crateStack(colors, r) {
  const a = crate(colors, r);
  const b = crate(colors, r);
  b.geo.rotateY(0.4).translate(0.05, 0.62, 0.02);
  const c = crate(colors, r);
  c.geo.rotateY(-0.2).translate(0.7, 0, 0.1);
  const kit = new Kit(colors);
  kit.pieces.push(a.geo, b.geo, c.geo);
  return { geo: kit.merge(), radius: 0.8 };
}

export function sacks(colors, r) {
  const kit = new Kit(colors);
  for (let i = 0; i < 3; i += 1) {
    const g = new THREE.SphereGeometry(0.26, 10, 8);
    g.scale(1, 1.25 + r() * 0.2, 0.85);
    g.translate(i * 0.42 - 0.42, 0.3, r() * 0.12);
    kit.push(g, 'sack', colors.sack);
    kit.cylinder('iron', 0.07, 0.09, 0.08, i * 0.42 - 0.42, 0.63, 0, 8);
  }
  return { geo: kit.merge(), radius: 0.6 };
}

export function flowerTub(colors, r) {
  const kit = new Kit(colors);
  kit.cylinder('timber', 0.36, 0.3, 0.42, 0, 0.21, 0, 10);
  kit.cylinder('door', 0.33, 0.33, 0.04, 0, 0.42, 0, 10);
  const blooms = colors.flowers;
  for (let i = 0; i < 9; i += 1) {
    const a = r() * Math.PI * 2;
    const d = r() * 0.24;
    const g = new THREE.SphereGeometry(0.07 + r() * 0.04, 6, 5);
    g.translate(Math.cos(a) * d, 0.5 + r() * 0.14, Math.sin(a) * d);
    kit.push(g, 'plaster', blooms[i % blooms.length]);
    const leaf = new THREE.SphereGeometry(0.09, 6, 5);
    leaf.scale(1, 0.6, 1).translate(Math.cos(a + 1) * d * 0.8, 0.46, Math.sin(a + 1) * d * 0.8);
    kit.push(leaf, 'plaster', colors.leaf);
  }
  return { geo: kit.merge(), radius: 0.38 };
}

export function stall(colors) {
  const kit = new Kit(colors);
  for (const [x, z] of [[-1, -0.6], [1, -0.6], [-1, 0.6], [1, 0.6]]) kit.box('timber', 0.1, 2.2, 0.1, x, 1.1, z);
  kit.box('timber', 2.2, 0.08, 1.2, 0, 0.9, 0.05);
  kit.box('door', 2.1, 0.8, 0.06, 0, 0.5, 0.62);
  // A striped awning, sloping toward the front.
  for (let i = 0; i < 6; i += 1) {
    kit.box('plaster', 0.37, 0.04, 1.5, -0.925 + i * 0.37, 2.2, 0.15, { rx: 0.22 });
    kit.push(kit.pieces.pop(), 'plaster', i % 2 ? colors.awningA : colors.awningB);
  }
  // Wares: apples, bread, a jar row.
  for (let i = 0; i < 7; i += 1) kit.push(new THREE.SphereGeometry(0.07, 8, 6).translate(-0.8 + i * 0.12, 1.0, 0.25), 'plaster', i % 3 ? '#c9442e' : '#e4b83e');
  for (let i = 0; i < 3; i += 1) kit.push(new THREE.SphereGeometry(0.13, 8, 6).scale(1.4, 0.7, 0.9).translate(0.25 + i * 0.28, 1.0, 0.2), 'plaster', '#c98a45');
  for (let i = 0; i < 4; i += 1) kit.cylinder('seal', 0.06, 0.06, 0.18, -0.6 + i * 0.16, 1.03, -0.25, 8);
  return { geo: kit.merge(), radius: 1.1 };
}

export function noticeBoard(colors) {
  const kit = new Kit(colors);
  kit.box('timber', 0.12, 1.9, 0.12, -0.7, 0.95, 0);
  kit.box('timber', 0.12, 1.9, 0.12, 0.7, 0.95, 0);
  kit.box('door', 1.6, 1.0, 0.08, 0, 1.3, 0);
  kit.box('thatch', 1.9, 0.08, 0.5, 0, 1.95, 0, { rx: 0.15 });
  const notes = ['#efe6cc', '#e6dcbe', '#f3ecd8', '#d9cfae'];
  for (let i = 0; i < 5; i += 1) {
    kit.box('plaster', 0.28, 0.34, 0.02, -0.5 + i * 0.25, 1.28 + (i % 2) * 0.12, 0.05, { rz: (i % 3 - 1) * 0.08 });
    kit.push(kit.pieces.pop(), 'plaster', notes[i % notes.length]);
  }
  return { geo: kit.merge(), radius: 0.3 };
}

export function washingLine(colors, r) {
  const kit = new Kit(colors);
  const span = 4.2;
  kit.box('timber', 0.1, 2.0, 0.1, -span / 2, 1.0, 0);
  kit.box('timber', 0.1, 2.0, 0.1, span / 2, 1.0, 0);
  kit.box('iron', span, 0.015, 0.015, 0, 1.9, 0);
  const cloth = colors.cloth;
  let x = -span / 2 + 0.35;
  while (x < span / 2 - 0.4) {
    const w = 0.35 + r() * 0.35;
    const h = 0.4 + r() * 0.35;
    kit.box('plaster', w, h, 0.02, x + w / 2, 1.9 - h / 2, 0, { rz: (r() - 0.5) * 0.06 });
    kit.push(kit.pieces.pop(), 'plaster', cloth[Math.floor(r() * cloth.length)]);
    x += w + 0.12;
  }
  return { geo: kit.merge(), radius: 0 };
}

/**
 * A road signpost: a leaning post with one pointing board per road that leaves the junction
 * (HANDOFF E1). `arms` are yaws in world space; the board points along each one.
 */
export function signpost(colors, r, arms = []) {
  const kit = new Kit(colors);
  const h = 2.0 + r() * 0.25;
  kit.cylinder('timber', 0.07, 0.09, h, 0, h / 2, 0, 8, { rz: (r() - 0.5) * 0.07 });
  kit.box('stone', 0.42, 0.14, 0.42, 0, 0.07, 0);
  arms.forEach((yaw, i) => {
    const y = h - 0.26 - i * 0.42;
    const board = new THREE.BoxGeometry(1.0, 0.24, 0.06);
    // The pointed end: a square turned 45 degrees, half sunk into the board's end.
    const tip = new THREE.BoxGeometry(0.17, 0.17, 0.06).rotateZ(Math.PI / 4);
    tip.translate(0.5, 0, 0);
    board.translate(0.5, 0, 0);
    for (const g of [board, tip]) {
      g.rotateY(yaw);
      g.translate(0, y, 0);
      kit.push(g, 'timber');
    }
  });
  return { geo: kit.merge(), radius: 0.16 };
}

export const PROPS = { barrel, crate, crateStack, sacks, flowerTub, stall, noticeBoard, washingLine, signpost };
