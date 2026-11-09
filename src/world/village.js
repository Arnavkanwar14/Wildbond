// Emberwick: places the generated buildings and props, textures the whole village with one
// shader (surface ids pick the pattern), gives everything physics, and lights it at night.
import * as THREE from 'three/webgpu';
import {
  attribute, vertexColor, positionWorld, float, vec3, vec4, mix, sin, abs, step, fract,
  mx_noise_float, uniform, color, smoothstep, time, clamp, normalWorld,
} from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import cfg from '../../data/emberwick.json';
import { record } from './placed.js';
import { buildHouse, buildWheel, buildHearth, buildWaystone, buildLamp, buildFence, SURFACE } from '../art/buildings.js';
import { mulberry32 } from './noise.js';
import { buildFire } from './fire.js';
import { PROPS } from '../art/props.js';
import { stylize, brush } from '../render/stylized.js';

/** One material for every village surface: vertex colour, plus a pattern chosen by id. */
function villageMaterial(glow) {
  const mat = new THREE.MeshStandardNodeMaterial({ metalness: 0 });
  const id = attribute('surface', 'float');
  const is = (k) => float(1).sub(step(float(0.5), abs(id.sub(k))));
  const p = positionWorld;

  const fine = mx_noise_float(p.mul(3.1));
  const broad = mx_noise_float(p.mul(0.45));
  // Plaster: mottled, and dirtier toward the plinth.
  const plaster = fine.mul(0.06).add(broad.mul(0.08)).add(0.97);
  // Timber: long grain along the world axes it tends to run on.
  const timber = mx_noise_float(vec3(p.x.mul(0.6), p.y.mul(14), p.z.mul(0.6))).mul(0.16).add(0.9);
  // Stone: coursed blocks with per-block tone.
  const course = step(float(0.9), fract(p.y.mul(2.6)));
  const stone = mx_noise_float(p.mul(1.6)).mul(0.14).add(0.92).sub(course.mul(0.28));
  // Thatch: steep straw streaks. Tile: rows of clay with a dark seam per row.
  const thatch = mx_noise_float(vec3(p.x.mul(9), p.y.mul(1.6), p.z.mul(9))).mul(0.2).add(0.9);
  const tileRow = step(float(0.82), fract(p.y.mul(3.4)));
  const tile = mx_noise_float(p.mul(2.2)).mul(0.1).add(0.95).sub(tileRow.mul(0.3));

  const pattern = is(SURFACE.plaster).mul(plaster)
    .add(is(SURFACE.timber).mul(timber))
    .add(is(SURFACE.stone).mul(stone))
    .add(is(SURFACE.thatch).mul(thatch))
    .add(is(SURFACE.tile).mul(tile))
    .add(is(SURFACE.window).add(is(SURFACE.door)).add(is(SURFACE.iron)).add(is(SURFACE.seal)));

  mat.colorNode = vec4(vertexColor().rgb.mul(pattern).mul(brush(p, 'village', normalWorld)), 1);
  stylize(mat);
  mat.roughnessNode = float(0.9)
    .sub(is(SURFACE.window).mul(0.75))
    .sub(is(SURFACE.iron).mul(0.45))
    .sub(is(SURFACE.tile).mul(0.2))
    .sub(is(SURFACE.seal).mul(0.6));
  mat.metalnessNode = is(SURFACE.iron).mul(0.8);

  // Windows glow at night with a slow flicker; the warden's seal always breathes softly.
  const flicker = mx_noise_float(vec3(p.x.mul(0.3), time.mul(1.7), p.z.mul(0.3))).mul(0.18).add(1);
  const windowGlow = color(cfg.colors.window).mul(glow.windows).mul(flicker);
  const sealGlow = color(cfg.colors.seal).mul(glow.seal).mul(sin(time.mul(1.3)).mul(0.25).add(0.9));
  mat.emissiveNode = windowGlow.mul(is(SURFACE.window)).add(sealGlow.mul(is(SURFACE.seal)));
  return mat;
}

export function buildVillage(field, scene, physics) {
  const r = mulberry32(cfg.seed);
  const glow = { windows: uniform(0), seal: uniform(cfg.glow.seal) };
  const material = villageMaterial(glow);
  const group = new THREE.Group();
  group.name = 'emberwick';
  const pieces = [];
  const footprints = [];
  const wheels = [];
  const chimneys = [];
  const lights = [];

  const toWorld = (geo, x, y, z, yaw) => {
    geo.applyMatrix4(new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw),
      new THREE.Vector3(1, 1, 1),
    ));
    return geo;
  };

  for (const spec of cfg.buildings) {
    const [x, z] = spec.at;
    const yaw = THREE.MathUtils.degToRad(spec.facing);
    // Floor sits just above the highest ground under the plinth's corners; the plinth
    // reaches down past the lowest ground under its corners and edges, so it never stands on air.
    const [w, d] = spec.size;
    const groundAt = (hw, hd) => [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0], [0, -1], [0, 1], [-1, 0], [1, 0]].map(([cx, cz]) => {
      const lx = cx * hw;
      const lz = cz * hd;
      return field.heightAt(x + lx * Math.cos(yaw) + lz * Math.sin(yaw), z - lx * Math.sin(yaw) + lz * Math.cos(yaw));
    });
    const under = groundAt(w / 2 + 0.2, d / 2 + 0.2);
    const floor = Math.max(...under.slice(0, 5)) + 0.3;
    const drop = floor - Math.min(...under) + cfg.plinthSink;
    const house = buildHouse(spec, r, cfg.colors, Math.max(1.85, drop), cfg.house);
    pieces.push(toWorld(house.geometry, x, floor, z, yaw));
    record('house', spec.id, house.geometry);
    footprints.push({ id: spec.id, x, z, yaw, hw: house.footprint.hw, hd: house.footprint.hd });
    const ch = house.extras.chimney;
    chimneys.push(new THREE.Vector3(x + ch.x * Math.cos(yaw) + ch.z * Math.sin(yaw), floor + ch.y, z - ch.x * Math.sin(yaw) + ch.z * Math.cos(yaw)));
    physics.addBox({ x, y: floor + house.body.height / 2 - 0.4, z }, { hx: house.body.hw, hy: house.body.height / 2 + 0.4, hz: house.body.hd }, yaw);

    if (house.extras.wheel) {
      const wcfg = house.extras.wheel;
      const wheel = new THREE.Mesh(buildWheel(wcfg.radius, cfg.colors), material);
      const wx = x + wcfg.x * Math.cos(yaw);
      const wz = z - wcfg.x * Math.sin(yaw);
      wheel.position.set(wx, floor + wcfg.y, wz);
      wheel.rotation.y = yaw;
      wheel.castShadow = true;
      wheel.receiveShadow = true;
      group.add(wheel);
      wheels.push(wheel);
    }
  }

  // Clutter: each placed next to a house (local offset from its footprint, door toward +Z) or
  // at a world point, merged into the village mesh.
  const houseAt = Object.fromEntries(footprints.map((f) => [f.id, f]));
  for (const c of cfg.clutter.items) {
    let x, z, yaw;
    if (c.near) {
      const h = houseAt[c.near];
      const lx = c.u[0] * h.hw + c.d[0];
      const lz = c.u[1] * h.hd + c.d[1];
      x = h.x + lx * Math.cos(h.yaw) + lz * Math.sin(h.yaw);
      z = h.z - lx * Math.sin(h.yaw) + lz * Math.cos(h.yaw);
      yaw = h.yaw + THREE.MathUtils.degToRad(c.facing ?? 0);
    } else {
      [x, z] = c.at;
      yaw = THREE.MathUtils.degToRad(c.facing ?? 0);
    }
    const y = field.heightAt(x, z);
    const built = PROPS[c.kind](cfg.clutter.colors, r);
    pieces.push(toWorld(built.geo, x, y, z, yaw));
    record('clutter', c.near ? `${c.kind}@${c.near}` : c.kind, built.geo);
    if (built.radius > 0) physics.addCylinder({ x, y: y + 0.5, z }, 0.5, built.radius);
  }

  for (const prop of cfg.props) {
    if (prop.kind === 'fence') {
      pieces.push(buildFence(prop.from, prop.to, (fx, fz) => field.heightAt(fx, fz), cfg.colors, r));
      record('fence', `fence ${prop.from}`, pieces[pieces.length - 1]);
      continue;
    }
    const [x, z] = prop.at;
    const y = field.heightAt(x, z);
    if (prop.kind === 'hearth') {
      pieces.push(toWorld(buildHearth(cfg.colors), x, y, z, 0));
      record('hearth', 'hearth', pieces[pieces.length - 1]);
      physics.addCylinder({ x, y: y + 0.4, z }, 0.4, 1.8);
      const light = new THREE.PointLight(cfg.hearthLight.color, cfg.hearthLight.intensity, cfg.hearthLight.distance, 2);
      light.position.set(x, y + 1.4, z);
      group.add(light);
      lights.push({ light, base: cfg.hearthLight.intensity, flicker: true, always: true });

      const fire = buildFire(cfg.fire);
      fire.group.position.set(x, y + cfg.fire.lift, z);
      group.add(fire.group);
    } else if (prop.kind === 'waystone') {
      pieces.push(toWorld(buildWaystone(cfg.colors), x, y - 0.1, z, r() * Math.PI));
      record('waystone', 'emberwick', pieces[pieces.length - 1]);
      physics.addCylinder({ x, y: y + 1.4, z }, 1.4, 0.7);
    } else if (prop.kind === 'lamp') {
      const yaw = r() * Math.PI * 2;
      pieces.push(toWorld(buildLamp(cfg.colors), x, y, z, yaw));
      record('lamp', `lamp ${x},${z}`, pieces[pieces.length - 1]);
      physics.addCylinder({ x, y: y + 1.6, z }, 1.6, 0.14);
      const light = new THREE.PointLight(cfg.lampLight.color, 0, cfg.lampLight.distance, 2);
      light.position.set(x + 0.75 * Math.cos(yaw), y + 2.6, z - 0.75 * Math.sin(yaw));
      group.add(light);
      lights.push({ light, base: cfg.lampLight.intensity, flicker: false, always: false });
    }
  }

  const mesh = new THREE.Mesh(mergeGeometries(pieces, false), material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.name = 'emberwick-buildings';
  group.add(mesh);
  scene.add(group);

  let clock = 0;
  return {
    group,
    footprints,
    chimneys,
    material,
    update(dt, night) {
      clock += dt;
      glow.windows.value = night ? cfg.glow.windowNight : cfg.glow.windowDay;
      for (const wheel of wheels) wheel.rotateX(-cfg.wheelSpeed * dt);
      for (const l of lights) {
        const on = l.always || night;
        const flick = l.flicker ? 0.85 + 0.15 * Math.sin(clock * 11.3) * Math.sin(clock * 7.1 + 1.3) : 1;
        l.light.intensity = on ? l.base * flick : 0;
      }
    },
  };
}
