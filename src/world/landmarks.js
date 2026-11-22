// Landmarks (HANDOFF E4): the Mossglen ruins, the Sealed Shrine's dais, braziers up the Cinder
// Steps road, the Bramble Gate's thorn wall and the broken Gust Bridge. Built with the buildings'
// Kit and merged into one mesh on the village material, so they share its shader and stone
// pattern; the seal ring glows with the village's seal uniform. Layout in data/landmarks.json.
import * as THREE from 'three/webgpu';
import { Kit, buildWaystone } from '../art/buildings.js';
import { buildFire } from './fire.js';
import { buildBeacon } from './beacon.js';
import { mulberry32 } from './noise.js';
import cfg from '../../data/landmarks.json';
import village from '../../data/emberwick.json';
import { record, gapUnder } from './placed.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

/** A stone column: base, fluted shaft, capital. Local, standing at the origin. */
function column(kit, height, r, x, y, z, { yaw = 0, lie = 0, broken = 1, id = 'column', ground = null } = {}) {
  const m = new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, lie)), V(1, 1, 1));
  const parts = [];
  parts.push(new THREE.BoxGeometry(r * 2.6, r * 0.6, r * 2.6).translate(0, r * 0.3, 0));
  const shaft = height * broken;
  parts.push(new THREE.CylinderGeometry(r * 0.92, r, shaft, 10).translate(0, r * 0.6 + shaft / 2, 0));
  if (broken >= 1) parts.push(new THREE.BoxGeometry(r * 2.4, r * 0.5, r * 2.4).translate(0, r * 0.6 + shaft + r * 0.25, 0));
  for (const p of parts) p.applyMatrix4(m);
  // A lying piece given the terrain settles until its lowest point meets the lowest ground under
  // it (a centre height left one end in the air on a slope). One lying on the dais is not given it.
  if (lie && ground) {
    const gap = gapUnder(parts[1], ground);
    if (gap > 0) for (const p of parts) p.translate(0, -gap, 0);
  }
  for (const p of parts) kit.push(p, 'stone');
  // A standing column rests on its base block; a lying one on its whole length.
  if (id) record('column', id, lie ? parts[1] : parts[0]);
}

/** A chain of iron links from a to b, sagging by `sag` metres at the middle. */
export function chain(kit, a, b, sag, link) {
  const len = a.distanceTo(b);
  const n = Math.max(3, Math.round(len / (link * 1.6)));
  for (let i = 0; i < n; i += 1) {
    const t = (i + 0.5) / n;
    const p = a.clone().lerp(b, t);
    p.y -= Math.sin(t * Math.PI) * sag;
    const dir = b.clone().sub(a).normalize();
    const g = new THREE.TorusGeometry(link, link * 0.22, 5, 10);
    g.scale(1.5, 1, 1);
    g.rotateX(i % 2 ? Math.PI / 2 : 0);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(1, 0, 0), dir));
    g.translate(p.x, p.y, p.z);
    kit.push(g, 'iron');
  }
}

export function buildLandmarks(field, scene, physics, material) {
  const kit = new Kit(village.colors);
  const r = mulberry32(cfg.seed);
  const group = new THREE.Group();
  group.name = 'landmarks';
  const ground = (x, z) => field.heightAt(x, z);
  let beacon = null;

  // Mossglen ruins: a broken colonnade. Two columns still stand with a seal ring between them.
  {
    const R = cfg.ruins;
    const [cx, cz] = R.at;
    const yaw = THREE.MathUtils.degToRad(R.facing);
    const along = V(Math.cos(yaw), 0, -Math.sin(yaw));
    const across = V(Math.sin(yaw), 0, Math.cos(yaw));
    const standing = [-1, 1].map((s) => V(cx, 0, cz).addScaledVector(along, s * R.span / 2));
    for (const p of standing) {
      const y = ground(p.x, p.z) - 0.2;
      column(kit, R.height, R.radius, p.x, y, p.z, { yaw, id: 'ruin column' });
      physics.addCylinder({ x: p.x, y: y + R.height / 2, z: p.z }, R.height / 2, R.radius * 1.3);
    }
    // A cracked lintel on the two, and the seal ring hanging beneath it.
    const top = Math.max(...standing.map((p) => ground(p.x, p.z))) + R.height + R.radius * 0.9;
    const lintel = new THREE.BoxGeometry(R.span + R.radius * 3, R.radius * 0.9, R.radius * 2.2);
    lintel.rotateZ(0.04).rotateY(yaw).translate(cx, top, cz);
    kit.push(lintel, 'stone');
    const ring = new THREE.TorusGeometry(R.ringRadius, 0.09, 8, 40);
    ring.rotateY(yaw).translate(cx, top - R.ringRadius - 0.6, cz);
    kit.push(ring, 'seal');
    chain(kit, V(cx, top - 0.3, cz).addScaledVector(along, -0.2), V(cx, top - 0.6, cz), 0, 0.08);
    // Fallen drums and whole columns lying in the moss around them.
    for (let i = 0; i < R.fallen; i += 1) {
      const a = (i / R.fallen) * Math.PI * 2 + r() * 0.6;
      const d = R.scatter[0] + r() * (R.scatter[1] - R.scatter[0]);
      const p = V(cx, 0, cz).addScaledVector(along, Math.cos(a) * d).addScaledVector(across, Math.sin(a) * d);
      const len = R.height * (0.35 + r() * 0.55);
      const y = ground(p.x, p.z) + R.radius * 0.6;
      column(kit, len, R.radius, p.x, y, p.z, { yaw: r() * Math.PI * 2, lie: Math.PI / 2 + (r() - 0.5) * 0.2, broken: 0.9, id: `fallen drum ${i}`, ground });
    }
  }

  // The Sealed Shrine: a stepped dais, four pillars chained to the broken seal hovering above.
  {
    const S = cfg.shrine;
    const [cx, cz] = S.at;
    const y0 = ground(cx, cz) - 0.3;
    const steps = S.steps.map(([rad, h]) => new THREE.Vector2(rad, h));
    // On sloping ground the bottom step reaches down past the lowest ground round its rim.
    let rimLow = Infinity;
    for (let k = 0; k < 32; k += 1) rimLow = Math.min(rimLow, ground(cx + Math.cos((k / 32) * Math.PI * 2) * steps[0].x, cz + Math.sin((k / 32) * Math.PI * 2) * steps[0].x));
    const foot = Math.min(0, rimLow - y0 - S.skirtSink);
    const profile = [new THREE.Vector2(0.001, foot), ...steps.flatMap((p, i) => (i === 0 ? [new THREE.Vector2(p.x, foot), p] : [new THREE.Vector2(p.x, steps[i - 1].y), p])), new THREE.Vector2(0.001, steps[steps.length - 1].y)];
    const dais = new THREE.LatheGeometry(profile, 24);
    dais.translate(cx, y0, cz);
    kit.push(dais, 'stone');
    record('dais', 'shrine dais', dais);
    const topY = y0 + steps[steps.length - 1].y;
    physics.addCylinder({ x: cx, y: y0 + steps[0].y / 2, z: cz }, steps[0].y / 2 + 0.3, steps[0].x);
    const heart = V(cx, topY + S.sealHeight, cz);
    for (let i = 0; i < 4; i += 1) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const px = cx + Math.cos(a) * S.pillarRadius;
      const pz = cz + Math.sin(a) * S.pillarRadius;
      const py = ground(px, pz) - 0.3;
      // One pillar has fallen: its stump stands, its top lies on the dais edge.
      const broken = i === 3 ? 0.35 : 1;
      column(kit, S.pillarHeight, 0.55, px, py, pz, { yaw: a, broken, id: `shrine pillar ${i}` });
      physics.addCylinder({ x: px, y: py + S.pillarHeight * broken / 2, z: pz }, S.pillarHeight * broken / 2, 0.75);
      if (i < 3) chain(kit, V(px, py + S.pillarHeight - 0.3, pz), heart.clone().addScaledVector(V(Math.cos(a), 0, Math.sin(a)), S.sealRadius), 1.2, 0.14);
      else column(kit, S.pillarHeight * 0.6, 0.55, px - Math.cos(a) * 3.2, topY + 0.2, pz - Math.sin(a) * 3.2, { yaw: a + 0.3, lie: Math.PI / 2, broken: 0.9, id: null });
    }
    // The seal: a ring broken open, its shards hanging where they cracked away.
    const seal = new THREE.TorusGeometry(S.sealRadius, 0.16, 10, 64, Math.PI * 1.65);
    seal.rotateX(Math.PI / 2 - 0.25).rotateY(0.6).translate(heart.x, heart.y, heart.z);
    kit.push(seal, 'seal');
    for (let i = 0; i < 3; i += 1) {
      const shard = new THREE.TorusGeometry(S.sealRadius, 0.16, 8, 10, 0.18);
      shard.rotateX(Math.PI / 2 - 0.25).rotateY(0.6 + Math.PI * 1.7 + i * 0.12).translate(heart.x, heart.y - 0.4 - i * 0.35, heart.z);
      kit.push(shard, 'seal');
    }
    // The pillar of light that marks the shrine from across the valley.
    // It rises from the broken seal, clear of Vaelgrim and of a battle staged by the dais.
    beacon = buildBeacon(S.beacon, heart);
    group.add(beacon.mesh);
  }

  // Braziers up the cliff road, every `spacing` metres: an iron bowl on three legs with a fire.
  {
    const B = cfg.braziers;
    const road = field.cfg.roads.find((rd) => rd.id === B.road);
    let carry = B.spacing * 0.5;
    for (let i = 1; i < road.points.length; i += 1) {
      const [ax, az] = road.points[i - 1];
      const [bx, bz] = road.points[i];
      const seg = Math.hypot(bx - ax, bz - az);
      const dir = V((bx - ax) / seg, 0, (bz - az) / seg);
      const side = V(dir.z, 0, -dir.x);
      for (let d = carry; d < seg; d += B.spacing) {
        const s = (Math.floor(d / B.spacing) % 2 ? 1 : -1) * (road.halfWidth + B.offset);
        const x = ax + dir.x * d + side.x * s;
        const z = az + dir.z * d + side.z * s;
        if (field.zoneAt(x, z)?.id !== B.zone) continue;
        let y = ground(x, z);
        const legs = [];
        for (let k = 0; k < 3; k += 1) {
          const a = (k / 3) * Math.PI * 2;
          legs.push(new THREE.CylinderGeometry(0.04, 0.05, 1.3, 5).rotateZ(0.25).rotateY(a).translate(x + Math.cos(a) * 0.25, y + 0.6, z + Math.sin(a) * 0.25));
        }
        // Splayed legs on a slope: drop the whole brazier until the lowest-hanging foot is down.
        const lift = Math.max(0, ...legs.map((leg) => gapUnder(leg, ground)));
        y -= lift;
        for (const leg of legs) kit.push(leg.translate(0, -lift, 0), 'iron');
        legs.forEach((leg, k) => record('brazier', `brazier ${Math.round(x)},${Math.round(z)} leg ${k}`, leg));
        kit.push(new THREE.LatheGeometry([[0.08, 0], [0.42, 0.1], [0.52, 0.34], [0.46, 0.36]].map(([px, py]) => new THREE.Vector2(px, py)), 12).translate(x, y + 1.15, z), 'iron');
        physics.addCylinder({ x, y: y + 0.7, z }, 0.7, 0.45);
        const fire = buildFire(B.fire);
        fire.group.position.set(x, y + 1.3, z);
        group.add(fire.group);
      }
      carry = (carry - seg) % B.spacing;
      if (carry < 0) carry += B.spacing;
    }
  }

  // The Bramble Gate: a wall of thorned vines across the road until Burn clears it.
  const brambles = { kit: new Kit(village.colors), colliders: [] };
  {
    const kit = brambles.kit;
    const T = cfg.brambles;
    const gate = field.cfg.gates.find((g) => g.id === 'brambles');
    const [gx, gz] = gate.position;
    const yaw = THREE.MathUtils.degToRad(T.facing);
    const across = V(Math.cos(yaw), 0, -Math.sin(yaw));
    for (let i = 0; i < T.vines; i += 1) {
      const u = (r() - 0.5) * T.width;
      const base = V(gx, 0, gz).addScaledVector(across, u);
      base.y = ground(base.x, base.z) - 0.1;
      const pts = [base];
      let p = base.clone();
      const lean = V((r() - 0.5) * 0.8, 1, (r() - 0.5) * 0.8);
      for (let k = 0; k < 5; k += 1) {
        p = p.clone().add(V((r() - 0.5) * 1.2, T.height / 5 * (0.6 + r() * 0.6), (r() - 0.5) * 1.2).multiply(lean));
        pts.push(p);
      }
      const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, T.thickness * (0.7 + r() * 0.6), 6, false);
      kit.push(tube, 'timber', T.vine);
      record('bramble', `bramble vine ${i}`, tube);
      // Leaf clumps along the vine, so the wall reads as a thicket, not a row of sticks.
      for (let k = 1; k < pts.length; k += 1) {
        const q = pts[k];
        const leaf = new THREE.IcosahedronGeometry(T.leafSize * (0.6 + r() * 0.7), 0);
        leaf.scale(1, 0.75, 1).translate(q.x + (r() - 0.5) * 0.4, q.y, q.z + (r() - 0.5) * 0.4);
        kit.push(leaf, 'thatch', T.leaves[Math.floor(r() * T.leaves.length)]);
      }
      for (let k = 0; k < 8; k += 1) {
        const q = pts[1 + Math.floor(r() * (pts.length - 1))].clone();
        const thorn = new THREE.ConeGeometry(0.07, 0.4, 4);
        thorn.rotateZ(Math.PI / 2).rotateY(r() * Math.PI * 2).translate(q.x, q.y, q.z);
        kit.push(thorn, 'timber', T.thorn);
      }
    }
    for (let u = -T.width / 2; u <= T.width / 2; u += 1.4) {
      const p = V(gx, 0, gz).addScaledVector(across, u);
      brambles.colliders.push(physics.addCylinder({ x: p.x, y: ground(p.x, p.z) + T.height / 2, z: p.z }, T.height / 2, 0.8));
    }
  }

  // The Gust Bridge: stone abutments on both lips of the chasm, rope posts, and the few planks
  // still dangling from the north side.
  {
    const G = cfg.gustBridge;
    const ch = field.cfg.chasm;
    for (const side of [-1, 1]) {
      // Walk out from the chasm's centre line until the ground levels off: that is the lip.
      const x = ch.centre[0] + G.offsetX;
      let z = ch.centre[1];
      for (let k = 0; k < 60 && !(Math.abs(ground(x, z + side) - ground(x, z)) < 0.4 && ground(x, z) > ground(x, ch.centre[1]) + 10); k += 1) z += side;
      const lipY = ground(x, z);
      z += side * G.lip;
      const y = lipY;   // the lip's height: out over the drop the ground falls away
      kit.push(new THREE.BoxGeometry(G.width + 0.8, 1.2, 2.2).translate(x, y - 0.3, z - side * 0.6), 'stone');
      // The abutments jut out over the drop (the torn deck hangs into the gap), so each stands on a
      // pier of the same stone reaching down the cliff face to the lowest ground under it.
      const deep = gapUnder(kit.pieces[kit.pieces.length - 1], ground) + G.pierSink;
      if (deep > G.pierSink) kit.push(new THREE.BoxGeometry(G.width + 0.6, deep, 2.0).translate(x, y - 0.9 - deep / 2 + 0.05, z - side * 0.6), 'stone');
      record('bridge', `gust abutment ${side > 0 ? 'north' : 'south'}`, kit.pieces[kit.pieces.length - 1]);
      for (const s of [-1, 1]) kit.push(new THREE.CylinderGeometry(0.12, 0.14, 1.6, 6).translate(x + s * G.width / 2, y + 0.9, z), 'timber');
      // The road side (north, side +1) keeps the torn end: two ropes and planks hanging into the
      // gap. The far side keeps a stub of deck.
      if (side > 0) {
        for (const s of [-1, 1]) {
          const top = V(x + s * G.width / 2, y + 1.5, z);
          const pts = [top, top.clone().add(V(0, -0.6, -side * 1.2)), top.clone().add(V(s * 0.2, -2.6, -side * 1.8)), top.clone().add(V(s * 0.3, -4.2, -side * 1.7))];
          kit.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 12, 0.04, 5, false), 'timber', G.rope);
        }
        for (let i = 0; i < G.planks; i += 1) {
          const plank = new THREE.BoxGeometry(G.width, 0.08, 0.34);
          plank.rotateX(1.3 + (r() - 0.5) * 0.3).rotateZ((r() - 0.5) * 0.3).translate(x + (r() - 0.5) * 0.3, y - 0.3 - i * 0.62, z - side * (1.4 + i * 0.08));
          kit.push(plank, 'timber');
        }
      } else {
        for (let i = 0; i < 3; i += 1) kit.push(new THREE.BoxGeometry(G.width, 0.08, 0.34).translate(x, y + 0.02, z - side * (0.4 + i * 0.4)), 'timber');
      }
    }
  }

  // Waystones, one per zone: the same stone as Emberwick's, on the landmark mesh.
  for (const w of cfg.waystones.list) {
    const [x, z] = w.at;
    const y = ground(x, z);
    kit.pieces.push(buildWaystone(village.colors).rotateY(r() * Math.PI).translate(x, y - 0.1, z));
    record('waystone', w.id, kit.pieces[kit.pieces.length - 1]);
    physics.addCylinder({ x, y: y + 1.4, z }, 1.4, 0.7);
  }

  const mesh = new THREE.Mesh(kit.merge(), material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.name = 'landmarks';
  group.add(mesh);
  // The brambles are their own mesh, pivoted at the gate, so Burn can shrink them away.
  const gate = field.cfg.gates.find((g) => g.id === 'brambles');
  const bGeo = brambles.kit.merge();
  bGeo.translate(-gate.position[0], -ground(...gate.position), -gate.position[1]);
  const bMesh = new THREE.Mesh(bGeo, material);
  bMesh.position.set(gate.position[0], ground(...gate.position), gate.position[1]);
  bMesh.castShadow = true;
  bMesh.receiveShadow = true;
  bMesh.name = 'brambles';
  group.add(bMesh);
  scene.add(group);
  return { group, beacon, clearings: cfg.clearings, bramblesFacing: cfg.brambles.facing, brambles: { mesh: bMesh, colliders: brambles.colliders } };
}
