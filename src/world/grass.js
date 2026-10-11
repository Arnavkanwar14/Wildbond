// GPU grass. Hundreds of thousands of blades, placed entirely in the vertex shader.
//
// The CPU draws one blade geometry N times and moves a grid origin with the camera. Each
// blade finds its world cell from its instance index, then reads ground height, growth,
// meadow and forest weight from the field textures. Seeds come from the WORLD cell, not the
// instance, so blades stay put as the grid slides with the camera.
import * as THREE from 'three/webgpu';
import {
  Fn, uniform, instanceIndex, positionLocal, float, vec2, vec3, vec4, texture, hash, time,
  mx_noise_float, smoothstep, mix, sin, cos, floor, normalize, length, max, pow, dot,
  varyingProperty, positionWorld, cameraPosition, transformNormalToView, clamp, color, mx_worley_noise_float, step,
} from 'three/tsl';
import { stylize } from '../render/stylized.js';
import veg from '../../data/vegetation.json';

const cfg = veg.grass;

function bladeGeometry(segments) {
  // x in [-1, 1] across the blade, y in [0, 1] up it. The shader gives it real size and shape.
  const positions = [];
  const normals = [];
  const indices = [];
  for (let s = 0; s < segments; s += 1) {
    const t = s / segments;
    positions.push(-1, t, 0, 1, t, 0);
    normals.push(0, 0, 1, 0, 0, 1);
  }
  positions.push(0, 1, 0);
  normals.push(0, 0, 1);
  for (let s = 0; s < segments - 1; s += 1) {
    const a = s * 2;
    indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const last = (segments - 1) * 2;
  indices.push(last, last + 1, segments * 2);

  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setIndex(indices);
  return geo;
}

export function buildGrass(fieldTex, scene, trample = null) {
  const uCamera = uniform(new THREE.Vector3());
  const uSun = uniform(new THREE.Vector3(0, 1, 0));
  // A trodden clearing (x, z, radius) where blades stand at uClearHeight of their height: a battle
  // in a meadow would otherwise hide a knee-high creature completely. Radius 0 means none.
  const uClear = uniform(new THREE.Vector3(0, 0, 0));
  const uClearHeight = uniform(1);
  const half = float(fieldTex.half);
  const size = float(fieldTex.size);

  const tRoot = uniform(color(cfg.colors.root));
  const tTip = uniform(color(cfg.colors.tip));
  const mRoot = uniform(color(cfg.colors.meadowRoot));
  const mTip = uniform(color(cfg.colors.meadowTip));
  const fRoot = uniform(color(cfg.colors.forestRoot));
  const fTip = uniform(color(cfg.colors.forestTip));

  // Assignable varyings: written inside the vertex Fn, read by the fragment nodes below.
  // (varying(node) computes a node in the vertex stage and cannot be assigned to.)
  const vT = varyingProperty('float', 'vBladeT');
  const vMeadow = varyingProperty('float', 'vMeadow');
  const vForest = varyingProperty('float', 'vForest');
  const vShade = varyingProperty('float', 'vShade');
  const vHue = varyingProperty('float', 'vHue');
  const vNormal = varyingProperty('vec3', 'vBladeNormal');
  const vFlower = varyingProperty('float', 'vFlower');
  const flowerA = uniform(color(cfg.flowers.colors[0]));
  const flowerB = uniform(color(cfg.flowers.colors[1]));
  const flowerC = uniform(color(cfg.flowers.colors[2]));

  // Two layers: dense blades near the camera, and a sparser ring of wider blades beyond, which
  // crossfade over the last 20% of the near radius. Same look, about half the blades.
  const lod = cfg.lod;
  const layers = [
    { name: 'grass', radius: lod.nearRadius, spacing: cfg.spacing, width: 1, inner: 0, fadeStart: lod.band, ahead: lod.nearAhead },
    { name: 'grass-far', radius: cfg.radius, spacing: lod.farSpacing, width: lod.farWidth, inner: lod.nearRadius, fadeStart: cfg.fadeStart, ahead: cfg.aheadFraction },
  ].map((L) => layer(L));
  const blades = layers.reduce((n, l) => n + l.count, 0);

  function layer(L) {
  const perSide = Math.round((L.radius * 2) / L.spacing);
  const geo = bladeGeometry(cfg.segments);
  geo.instanceCount = perSide * perSide;
  // The mesh sits at the origin and blades carry world positions; bounds are meaningless.
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  const uOrigin = uniform(new THREE.Vector2());       // camera cell, in whole grid steps
  const N = float(perSide);
  const spacing = float(L.spacing);

  const material = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: 0.86, metalness: 0 });

  material.positionNode = Fn(() => {
    const i = float(instanceIndex);
    const gx = i.mod(N);
    const gz = floor(i.div(N));
    const cell = vec2(gx, gz).sub(N.mul(0.5)).add(uOrigin);
    // World-cell id: stable while the camera moves, so each blade keeps its identity. Kept under
    // 2^24 so a float holds it exactly: (x+4096)*8192 reached 67M, where floats step by 4, so four
    // neighbouring cells shared one seed and the meadow grew in ploughed-looking rows.
    const id = cell.x.add(4096).mod(2048).mul(2048).add(cell.y.add(4096).mod(2048));
    const r1 = hash(id);
    const r2 = hash(id.add(1000003));
    const r3 = hash(id.add(2000003));
    const r4 = hash(id.add(3000017));

    const xz = cell.add(vec2(r1, r2)).mul(spacing);
    const uv = xz.add(half).div(size);
    const ground = texture(fieldTex.height, uv).level(0).r;
    const growth = texture(fieldTex.growth, uv).level(0);

    const metres = length(xz.sub(uCamera.xz));
    const dist = metres.div(L.radius);
    let fade = float(1).sub(smoothstep(L.fadeStart, 1.0, dist));
    if (L.inner > 0) fade = fade.mul(smoothstep(L.inner * lod.band, L.inner, metres));
    const alive = smoothstep(cfg.densityCut, cfg.densityCut + 0.2, growth.r.sub(r3.mul(0.35))).mul(fade);

    const lawn = mix(float(cfg.lawnHeight[0]), float(cfg.lawnHeight[1]), r4);
    const meadow = mix(float(cfg.bladeHeight[0]), float(cfg.bladeHeight[1]), r4);
    const clearDist = length(xz.sub(uClear.xy));
    const trodden = mix(uClearHeight, float(1), smoothstep(uClear.z.mul(0.6), uClear.z.add(0.001), clearDist));
    // Clumps: blades near a clump's heart stand taller, so a field reads as tufts, not a carpet.
    const clump = float(1).sub(smoothstep(0.0, 0.85, mx_worley_noise_float(xz.mul(cfg.clumps.scale))));
    const clumpH = mix(float(cfg.clumps.height[0]), float(cfg.clumps.height[1]), clump);
    // Wildflowers: a share of blades, more in the meadow, carry a coloured head.
    const flowerOdds = mix(float(cfg.flowers.chance), float(cfg.flowers.meadowChance), growth.g);
    const flower = step(hash(id.add(4000037)), flowerOdds);
    // Trample: pressed blades lose height and lean away from the press, down the slope of the
    // trample field (sampled a texel either side), so a trail parts rather than just shrinks.
    let press = float(0);
    let awayX = float(0);
    let awayZ = float(0);
    if (trample) {
      const tuv = xz.div(trample.worldSize);
      const e = 1 / trample.texture.image.width;
      press = texture(trample.texture, tuv).level(0).r;
      const gx = texture(trample.texture, tuv.add(vec2(e, 0))).level(0).r.sub(texture(trample.texture, tuv.sub(vec2(e, 0))).level(0).r);
      const gz = texture(trample.texture, tuv.add(vec2(0, e))).level(0).r.sub(texture(trample.texture, tuv.sub(vec2(0, e))).level(0).r);
      const gl = max(length(vec2(gx, gz)), 1e-4);
      // Flat ground at the heart of a press has no slope; lean along the blade's own yaw there.
      const edge = smoothstep(0.0, 0.08, gl);
      awayX = mix(sin(r1.mul(6.2831)), gx.negate().div(gl), edge);
      awayZ = mix(cos(r1.mul(6.2831)), gz.negate().div(gl), edge);
    }
    const flat = float(1).sub(press.mul(cfg.trample.flatten));
    const h = mix(lawn, meadow, smoothstep(0.15, 0.7, growth.g)).mul(alive).mul(trodden).mul(clumpH).mul(mix(float(1), float(cfg.flowers.height), flower)).mul(flat);
    const t = positionLocal.y;
    const yaw = r1.mul(6.2831);

    // Wind: a travelling noise field plus slow broad gusts.
    const windUV = xz.mul(cfg.wind.scale).add(vec2(time.mul(cfg.wind.speed), time.mul(cfg.wind.speed * 0.37)));
    const gust = mx_noise_float(xz.mul(cfg.wind.gustScale).add(time.mul(0.12))).mul(0.5).add(0.5);
    const wind = mx_noise_float(windUV).mul(cfg.wind.strength).mul(gust.mul(cfg.wind.gustStrength).add(0.6));
    const lean = float(cfg.bend).add(wind).mul(t).mul(t).mul(h);

    // A rounded leaf, not a spike: an elliptical width profile, and a wider head on flowers.
    // Taper: 0.5 is an ellipse, which stays wide almost to the tip and read as tulip leaves.
    const width = float(cfg.bladeWidth * L.width).mul(pow(float(1).sub(t.mul(t)), cfg.taper)).mul(alive)
      .mul(mix(float(1), float(cfg.flowers.headWidth), flower.mul(smoothstep(0.55, 0.85, t))));
    const side = positionLocal.x.mul(width);
    const cy = cos(yaw);
    const sy = sin(yaw);
    // Blade faces along its yaw; wind pushes every blade along the same world direction.
    const pushed = press.mul(cfg.trample.lean).mul(t).mul(h);
    const offX = side.mul(cy).add(lean.mul(0.35).mul(sy)).add(wind.mul(t).mul(t).mul(h).mul(0.9)).add(awayX.mul(pushed));
    const offZ = float(0).sub(side.mul(sy)).add(lean.mul(0.35).mul(cy)).add(wind.mul(t).mul(t).mul(h).mul(0.35)).add(awayZ.mul(pushed));

    vT.assign(t);
    vMeadow.assign(growth.g);
    vForest.assign(growth.b);
    vShade.assign(r2.mul(0.25).add(0.85));
    vHue.assign(r3);
    vFlower.assign(flower.mul(r4.mul(2.999).add(1)));
    // A soft normal: mostly up, leaning toward the blade's face, so fields light like a fur.
    vNormal.assign(normalize(vec3(sy.mul(0.45), 1, cy.mul(0.45))));

    return vec3(xz.x.add(offX), ground.add(t.mul(h).mul(float(1).sub(press.mul(t).mul(0.35)))), xz.y.add(offZ));
  })();

  const rootColor = mix(mix(tRoot, mRoot, vMeadow), fRoot, vForest);
  // Not every meadow blade is gold: a share stay green, which is what stops a field reading as wheat.
  const meadowTip = mix(mTip, tTip, smoothstep(1 - cfg.greenInMeadow, 1.0, vHue));
  const tipColor = mix(mix(tTip, meadowTip, vMeadow), fTip, vForest);
  const flowerColor = mix(mix(flowerA, flowerB, step(1.5, vFlower)), flowerC, step(2.5, vFlower));
  const bladeColor = mix(rootColor, tipColor, pow(vT, 0.9));
  const base = mix(bladeColor, flowerColor, step(0.5, vFlower).mul(smoothstep(0.62, 0.8, vT))).mul(vShade);
  // Root occlusion: the bottom of a dense field never sees the sky.
  const occlusion = smoothstep(0.0, 0.45, vT).mul(0.55).add(0.45);
  material.colorNode = vec4(base.mul(occlusion), 1);
  material.normalNode = transformNormalToView(vNormal);

  // Back-lit glow: blades between the eye and a low sun light up at their tips.
  const view = normalize(positionWorld.sub(cameraPosition));
  const backlit = pow(max(dot(view, uSun), 0), 5).mul(vT).mul(cfg.translucency);
  material.emissiveNode = tipColor.mul(backlit).mul(clamp(uSun.y.mul(4), 0, 1));

  stylize(material);
  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.name = L.name;
  scene.add(mesh);
  return {
    mesh,
    count: geo.instanceCount,
    place(cameraPos, forward) {
      const ox = cameraPos.x + (forward ? forward.x * L.radius * L.ahead : 0);
      const oz = cameraPos.z + (forward ? forward.z * L.radius * L.ahead : 0);
      uOrigin.value.set(Math.round(ox / L.spacing), Math.round(oz / L.spacing));
    },
  };
  }

  // One handle for both layers: `mesh` stands for the pair so callers can hide grass as a whole.
  const group = new THREE.Group();
  group.name = 'grass';
  for (const l of layers) { scene.remove(l.mesh); group.add(l.mesh); }
  scene.add(group);

  return {
    mesh: group,
    layers,
    blades,
    /** The blade squares sit ahead of the camera, so the same blade count covers what is seen. */
    update(cameraPos, sunDir, forward = null) {
      for (const l of layers) l.place(cameraPos, forward);
      uCamera.value.copy(cameraPos);
      if (sunDir) uSun.value.copy(sunDir);
    },
    /** Flattens blades within `radius` of (x, z) to `height` of their size; radius 0 clears it. */
    setClearing(x, z, radius, height = 1) {
      uClear.value.set(x, z, radius);
      uClearHeight.value = height;
    },
  };
}
