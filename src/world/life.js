// Ambient life (HANDOFF E2): chimney smoke over Emberwick, butterflies over Sunmeadow by day,
// fireflies in Mossglen at night, and birds wheeling over the valley. Each is ONE instanced mesh
// whose motion lives entirely in the vertex shader (time + per-instance seeds); the CPU only
// feeds a day/night uniform. Homes are picked once on the CPU so the shader never samples the
// heightfield.
import * as THREE from 'three/webgpu';
import {
  Fn, attribute, time, float, vec3, sin, cos, fract, mix, smoothstep, abs, uv, uniform, color,
  positionLocal, cameraWorldMatrix, max, varying,
} from 'three/tsl';
import { mulberry32 } from './noise.js';
import cfg from '../../data/life.json';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

/** Right/up camera axes times a quad's local corner: a billboard built in the vertex shader. */
const billboard = (size) => cameraWorldMatrix.element(0).xyz.mul(positionLocal.x.mul(size))
  .add(cameraWorldMatrix.element(1).xyz.mul(positionLocal.y.mul(size)));

/** An instanced copy of `base` carrying per-instance `home` (xyz) and `seed` (w). */
function instanced(base, homes, rng) {
  const geo = new THREE.InstancedBufferGeometry();
  geo.copy(base);
  const data = new Float32Array(homes.length * 4);
  homes.forEach((h, i) => { data[i * 4] = h.x; data[i * 4 + 1] = h.y; data[i * 4 + 2] = h.z; data[i * 4 + 3] = rng(); });
  geo.setAttribute('home', new THREE.InstancedBufferAttribute(data, 4));
  geo.instanceCount = homes.length;
  return geo;
}

/**
 * `swarms` clusters of `count` points in a zone: a swarm centre inside the zone's ellipse, each
 * point within `radius` m of it, `lift` m above the ground. (Spread evenly over a whole zone,
 * 60 butterflies came to one per 400 m2 and no view ever held one.)
 */
function swarms(field, zoneId, swarmCount, count, radius, lift, rng) {
  const out = [];
  for (const c of scatter(field, zoneId, swarmCount, 0, rng, 0.8)) {
    for (let i = 0; i < count; i += 1) {
      const a = rng() * Math.PI * 2;
      const r = Math.sqrt(rng()) * radius;
      const x = c.x + Math.cos(a) * r;
      const z = c.z + Math.sin(a) * r;
      out.push(V(x, field.heightAt(x, z) + lift, z));
    }
  }
  return out;
}

/** Points scattered in a zone's ellipse at `lift` metres above the ground. */
function scatter(field, zoneId, count, lift, rng, spread = 1) {
  const zone = field.cfg.zones.find((z) => z.id === zoneId);
  const out = [];
  let guard = 0;
  while (out.length < count && guard < count * 40) {
    guard += 1;
    const a = rng() * Math.PI * 2;
    const r = Math.sqrt(rng()) * spread;
    const x = zone.centre[0] + Math.cos(a) * r * zone.radius[0];
    const z = zone.centre[1] + Math.sin(a) * r * zone.radius[1];
    if (field.zoneAt(x, z)?.id !== zoneId) continue;
    out.push(V(x, field.heightAt(x, z) + lift, z));
  }
  return out;
}

export function buildLife(field, village, scene) {
  const rng = mulberry32(cfg.seed);
  const day = uniform(1);
  const group = new THREE.Group();
  group.name = 'life';
  const home = attribute('home', 'vec4');
  const seed = home.w;

  // Chimney smoke: puffs that rise, swell, lean downwind and fade, looping per chimney.
  {
    const S = cfg.smoke;
    const homes = village.chimneys.flatMap((c) => Array.from({ length: S.perChimney }, () => c));
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    const life = fract(time.mul(S.speed).add(seed));
    const size = mix(float(S.size[0]), float(S.size[1]), life);
    mat.positionNode = home.xyz.add(vec3(life.mul(life).mul(S.drift[0]), life.mul(S.rise), life.mul(S.drift[1]))).add(billboard(size));
    const puff = float(1).sub(smoothstep(0.15, 0.5, uv().sub(0.5).length()));
    mat.colorNode = mix(color(S.color), color(S.colorNight), float(1).sub(day));
    // The fade is computed per vertex: an instanced attribute read in the fragment stage was 0.
    const fade = varying(smoothstep(0.0, 0.12, life).mul(float(1).sub(life)));
    mat.opacityNode = puff.mul(fade).mul(S.opacity);
    const mesh = new THREE.Mesh(instanced(new THREE.PlaneGeometry(1, 1), homes, rng), mat);
    mesh.frustumCulled = false;
    mesh.name = 'chimney-smoke';
    group.add(mesh);
  }

  // Butterflies: two wing quads hinged on the body, flapping; each loops a lazy figure-eight
  // around its flower. Hidden (scaled to nothing) at night.
  {
    const B = cfg.butterflies;
    const homes = swarms(field, B.zone, B.swarms, B.perSwarm, B.radius, B.lift, rng);
    const wings = [];
    for (const side of [-1, 1]) {
      const w = new THREE.PlaneGeometry(B.size, B.size * 0.8);
      w.translate(side * B.size / 2, 0, 0);
      w.rotateX(-Math.PI / 2);
      wings.push(w);
    }
    const base = new THREE.BufferGeometry();
    const merged = wings.reduce((acc, g) => { acc.push(...g.attributes.position.array); return acc; }, []);
    base.setAttribute('position', new THREE.Float32BufferAttribute(merged, 3));
    base.setAttribute('uv', new THREE.Float32BufferAttribute([...wings[0].attributes.uv.array, ...wings[1].attributes.uv.array], 2));
    base.setIndex([0, 2, 1, 2, 3, 1, 4, 6, 5, 6, 7, 5]);
    const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
    mat.positionNode = Fn(() => {
      const t = time.mul(B.speed).add(seed.mul(40));
      const flap = sin(time.mul(B.flap).add(seed.mul(20))).mul(0.9);
      const p = positionLocal;
      // Rotate each wing about the body axis (z) by +-flap.
      const s = p.x.sign();
      const ax = abs(p.x);
      const local = vec3(s.mul(ax.mul(cos(flap))), ax.mul(sin(flap)), p.z);
      const yaw = t.mul(0.5).add(seed.mul(6.28));
      const rot = vec3(local.x.mul(cos(yaw)).add(local.z.mul(sin(yaw))), local.y, local.z.mul(cos(yaw)).sub(local.x.mul(sin(yaw))));
      const path = vec3(sin(t).mul(B.range), sin(t.mul(2.3)).mul(0.35).add(0.2), sin(t.mul(2)).mul(B.range * 0.5));
      return home.xyz.add(path).add(rot.mul(day));
    })();
    const wingShape = float(1).sub(smoothstep(0.35, 0.5, uv().sub(0.5).length()));
    const tint = mix(mix(color(B.colors[0]), color(B.colors[1]), smoothstep(0.33, 0.34, seed)), color(B.colors[2]), smoothstep(0.66, 0.67, seed));
    mat.colorNode = tint.mul(mix(float(0.75), float(1.1), uv().y));
    mat.opacityNode = wingShape;
    mat.alphaTest = 0.5;
    const mesh = new THREE.Mesh(instanced(base, homes, rng), mat);
    mesh.frustumCulled = false;
    mesh.name = 'butterflies';
    group.add(mesh);
  }

  // Fireflies: tiny glowing points drifting and blinking under the Mossglen canopy at night.
  {
    const F = cfg.fireflies;
    const homes = swarms(field, F.zone, F.swarms, F.perSwarm, F.radius, F.lift, rng);
    // Normal blending: additive also added each quad's normal into the AO target (a dark square).
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    const t = time.mul(F.speed).add(seed.mul(30));
    const drift = vec3(sin(t).mul(F.range), sin(t.mul(1.7)).mul(F.range * 0.4), cos(t.mul(1.3)).mul(F.range));
    const blink = max(sin(time.mul(F.blink).add(seed.mul(17))), 0).pow(3);
    const night = float(1).sub(day);
    mat.positionNode = home.xyz.add(drift).add(billboard(float(F.size).mul(night)));
    const glow = float(1).sub(smoothstep(0.0, 0.5, uv().sub(0.5).length())).pow(2);
    mat.colorNode = color(F.color).mul(F.intensity);
    mat.opacityNode = glow.mul(varying(blink)).mul(night);
    const mesh = new THREE.Mesh(instanced(new THREE.PlaneGeometry(1, 1), homes, rng), mat);
    mesh.frustumCulled = false;
    mesh.name = 'fireflies';
    group.add(mesh);
  }

  // Birds: small flapping V shapes circling in flocks high over the meadows, by day.
  {
    const K = cfg.birds;
    const homes = [];
    for (const f of K.flocks) {
      const c = V(f.at[0], field.heightAt(f.at[0], f.at[1]) + f.height, f.at[1]);
      for (let i = 0; i < K.perFlock; i += 1) homes.push(c.clone().add(V((rng() - 0.5) * 6, (rng() - 0.5) * 3, (rng() - 0.5) * 6)));
    }
    const base = new THREE.BufferGeometry();
    const s = K.size;
    base.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, s * 0.3, -s, 0, -s * 0.1, 0, 0, -s * 0.2, s, 0, -s * 0.1], 3));
    base.setIndex([0, 1, 2, 0, 2, 3]);
    const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
    mat.positionNode = Fn(() => {
      const t = time.mul(K.speed).add(seed.mul(0.6));
      const p = positionLocal;
      const flap = sin(time.mul(K.flap).add(seed.mul(9))).mul(abs(p.x)).mul(0.6);
      const local = vec3(p.x, p.y.add(flap), p.z);
      // Circle the flock centre; the heading is the circle's tangent.
      const r = float(K.radius).mul(seed.mul(0.3).add(0.85));
      const pos = vec3(cos(t).mul(r), sin(t.mul(0.7)).mul(1.5), sin(t).mul(r));
      const yaw = t.negate();
      const rot = vec3(local.x.mul(cos(yaw)).add(local.z.mul(sin(yaw))), local.y, local.z.mul(cos(yaw)).sub(local.x.mul(sin(yaw))));
      return home.xyz.add(pos).add(rot.mul(day));
    })();
    mat.colorNode = color(K.color);
    const mesh = new THREE.Mesh(instanced(base, homes, rng), mat);
    mesh.frustumCulled = false;
    mesh.name = 'birds';
    group.add(mesh);
  }

  scene.add(group);
  return {
    group,
    /** sunY: the sun direction's height; creatures of the day fade out as it sets. */
    update(sunY) { day.value = THREE.MathUtils.smoothstep(sunY, cfg.nightBelow, cfg.dayAbove); },
  };
}
