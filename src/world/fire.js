// A painted campfire: three crossed flame ribbons whose alpha is scrolling noise shaped into
// tongues, a hot core glow, sparks that rise and wink out, and a thin smoke column. All motion
// is in the shaders (time-driven), so the fire costs nothing on the CPU.
import * as THREE from 'three/webgpu';
import {
  Fn, uv, time, float, vec2, vec3, vec4, mix, smoothstep, pow, abs, fract, sin, color, mx_noise_float,
  positionLocal, instanceIndex, hash, cameraWorldMatrix,
} from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** A quad corner spread along the camera's right and up axes: a billboard in the shader. */
const facing = (scale) => cameraWorldMatrix.element(0).xyz.mul(positionLocal.x.mul(scale)).add(cameraWorldMatrix.element(1).xyz.mul(positionLocal.y.mul(scale)));

export function buildFire(cfg) {
  const group = new THREE.Group();
  group.name = 'fire';

  // Flames: crossed quads, each with its own noise offset (baked into uv.x > 1 per ribbon).
  const ribbons = [];
  for (let i = 0; i < 3; i += 1) {
    const q = new THREE.PlaneGeometry(cfg.width, cfg.height, 1, 1);
    q.translate(0, cfg.height / 2, 0);
    q.rotateY((i / 3) * Math.PI);
    const u = q.attributes.uv;
    for (let k = 0; k < u.count; k += 1) u.setX(k, u.getX(k) + i * 3);
    ribbons.push(q);
  }
  const flameGeo = mergeGeometries(ribbons);
  const flame = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
  const f = Fn(() => {
    const p = uv();
    const x = fract(p.x).sub(0.5);
    const y = p.y;
    const seed = p.x.sub(fract(p.x));
    const n1 = mx_noise_float(vec2(x.mul(3.2).add(seed), y.mul(2.4).sub(time.mul(cfg.speed))));
    const n2 = mx_noise_float(vec2(x.mul(7).add(seed.mul(1.7)), y.mul(5).sub(time.mul(cfg.speed * 1.8))));
    // A teardrop that narrows to the tip, torn by the noise into tongues.
    const width = float(0.5).mul(pow(float(1).sub(y), 0.55)).mul(smoothstep(0.0, 0.25, y).mul(0.4).add(0.6));
    const shape = float(1).sub(smoothstep(width.mul(0.55), width, abs(x.add(n1.mul(0.14).mul(y)))));
    const body = shape.mul(smoothstep(0.0, 0.08, y)).sub(smoothstep(0.5, 1.0, y.add(n2.mul(0.3))).mul(0.9)).clamp();
    const heat = float(1).sub(y).mul(body);
    const col = mix(mix(color(cfg.colors[2]), color(cfg.colors[1]), smoothstep(0.15, 0.45, heat)), color(cfg.colors[0]), smoothstep(0.55, 0.85, heat));
    return vec4(col.mul(cfg.intensity), body);
  })();
  flame.colorNode = f.rgb;
  flame.opacityNode = f.a;
  const flames = new THREE.Mesh(flameGeo, flame);
  flames.renderOrder = 2;
  group.add(flames);

  // Sparks: instanced tiny quads rising on their own paths, looping.
  const sparkGeo = new THREE.InstancedBufferGeometry();
  sparkGeo.copy(new THREE.PlaneGeometry(cfg.sparks.size, cfg.sparks.size));
  sparkGeo.instanceCount = cfg.sparks.count;
  const spark = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  const i = float(instanceIndex);
  const life = fract(time.mul(cfg.sparks.speed).mul(hash(i).mul(0.6).add(0.7)).add(hash(i.add(17))));
  const drift = vec3(
    sin(life.mul(6).add(hash(i.add(3)).mul(6.28))).mul(0.25).mul(life),
    life.mul(cfg.sparks.rise),
    sin(life.mul(5).add(hash(i.add(7)).mul(6.28))).mul(0.25).mul(life),
  );
  const start = vec3(hash(i.add(11)).sub(0.5).mul(0.5), 0.3, hash(i.add(13)).sub(0.5).mul(0.5));
  spark.positionNode = facing(float(1).sub(life)).add(start).add(drift);
  spark.colorNode = mix(color(cfg.colors[0]), color(cfg.colors[2]), life).mul(cfg.intensity * 1.5);
  spark.opacityNode = float(1).sub(life).mul(smoothstep(0.0, 0.05, life));
  const sparks = new THREE.Mesh(sparkGeo, spark);
  sparks.frustumCulled = false;
  group.add(sparks);

  // Smoke: soft grey puffs rising slowly above the flame, lit by nothing.
  const smokeGeo = new THREE.InstancedBufferGeometry();
  smokeGeo.copy(new THREE.PlaneGeometry(1, 1));
  smokeGeo.instanceCount = cfg.smoke.count;
  const smoke = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
  const sl = fract(time.mul(cfg.smoke.speed).add(i.div(cfg.smoke.count)));
  const size = mix(float(cfg.smoke.size[0]), float(cfg.smoke.size[1]), sl);
  const lean = vec3(sl.mul(sl).mul(cfg.smoke.lean), 0, 0);
  smoke.positionNode = facing(size).add(vec3(0, float(cfg.height * 0.8).add(sl.mul(cfg.smoke.rise)), 0)).add(lean);
  const puff = float(1).sub(smoothstep(0.2, 0.5, uv().sub(0.5).length()));
  smoke.colorNode = color(cfg.smoke.color);
  smoke.opacityNode = puff.mul(smoothstep(0.0, 0.15, sl)).mul(float(1).sub(sl)).mul(cfg.smoke.opacity);
  const smokeMesh = new THREE.Mesh(smokeGeo, smoke);
  smokeMesh.frustumCulled = false;
  smokeMesh.renderOrder = 1;
  group.add(smokeMesh);

  return { group };
}
