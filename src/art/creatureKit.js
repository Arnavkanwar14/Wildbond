// Shared parts for every creature body plan: primitives, vertex painting, readable eyes, and
// the creature materials. Plans import from here so a new body type is only its own shape
// and motion.
import * as THREE from 'three/webgpu';
import {
  vertexColor, positionView, normalView, vec3, vec4, float, pow, clamp, dot, normalize, color, uniform,
  time, sin, mx_worley_noise_vec2, mx_noise_float, smoothstep, mix, positionGeometry, texture, uv, normalMap,
} from 'three/tsl';
import { skin, part, assemble as assembleRig } from './skeleton.js';
import { tagEllipsoid } from './sdf.js';
import { sculptBody } from './sculpt.js';
import { buildFace } from './face.js';
import { stylize, brush, bindPosition, bindNormal } from '../render/stylized.js';
import style from '../../data/style.json';

export { defineSkeleton, skin, part, rot, pos, clip } from './skeleton.js';
export { tube } from './tube.js';

export const V = (x, y, z) => new THREE.Vector3(x, y, z);

export function ellipsoid(rx, ry, rz, x, y, z, seg = 18) {
  const g = new THREE.SphereGeometry(1, seg, Math.round(seg * 0.75));
  g.scale(rx, ry, rz);
  g.translate(x, y, z);
  return tagEllipsoid(g, [x, y, z], [rx, ry, rz]);
}

export function solid(geo, hex, jitter = 0, rng = Math.random) {
  const c = new THREE.Color(hex);
  if (jitter) c.offsetHSL((rng() - 0.5) * jitter * 0.1, 0, (rng() - 0.5) * jitter);
  const n = geo.attributes.position.count;
  const out = new Float32Array(n * 3);
  for (let i = 0; i < n; i += 1) { out[i * 3] = c.r; out[i * 3 + 1] = c.g; out[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(out, 3));
  if (geo.attributes.along) geo.deleteAttribute('along');
  return geo;
}

/** Belly below, back on top, optional stripes along a tube's `along` attribute. */
export function paint(geo, colors, { stripes = 0, bellyBias = 0, backAmount = 0.7 } = {}) {
  const body = new THREE.Color(colors.body);
  const belly = new THREE.Color(colors.belly);
  const back = new THREE.Color(colors.back);
  const pos = geo.attributes.position;
  const nrm = geo.attributes.normal;
  const along = geo.attributes.along;
  const out = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i += 1) {
    const ny = nrm ? nrm.getY(i) : 0;
    c.copy(body).lerp(belly, THREE.MathUtils.smoothstep(-ny + bellyBias, 0.15, 0.85));
    c.lerp(back, THREE.MathUtils.smoothstep(ny, 0.55, 0.95) * backAmount);
    if (stripes && along) {
      const band = Math.sin(along.getX(i) * Math.PI * 2 * stripes);
      c.lerp(back, THREE.MathUtils.smoothstep(band, 0.55, 0.9) * THREE.MathUtils.smoothstep(ny, 0.1, 0.6) * 0.85);
    }
    out[i * 3] = c.r; out[i * 3 + 1] = c.g; out[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(out, 3));
  if (along) geo.deleteAttribute('along');
  return geo;
}

/** Two big eyes: pale sclera, dark pupil, catch-light. Readable faces make base forms cute. */
export function addEyes(add, centre, size, spread, bones, { outward = 0, anime = null } = {}) {
  // Where the eyes are, for the face (lids, brows, mouth) built at assemble time.
  if (add.pieces) add.pieces.face = { centre: centre.clone(), size, spread, bone: bones[0], z: centre.z - Math.abs(outward) * size };
  for (const s of [-1, 1]) {
    const x = centre.x + s * spread;
    const z = centre.z - Math.abs(outward) * size;
    if (anime) {
      // CREATURE-PLAN CD2: a tall eye with a dark limbal ring, a glowing iris, a pupil and two
      // catch-lights, stacked a little proud of each other so each layer shows.
      const lx = x + s * size * 0.05;
      add('sclera', solid(ellipsoid(size, size * 1.18, size * 0.6, x, centre.y, z, 18), '#f6f3ea'), bones, 8);
      add('sclera', solid(ellipsoid(size * 0.74, size * 0.9, size * 0.4, lx, centre.y - size * 0.04, z + size * 0.3, 16), anime.ring), bones, 8);
      add('eye', solid(ellipsoid(size * 0.62, size * 0.78, size * 0.4, lx, centre.y - size * 0.04, z + size * 0.36, 16), '#000000'), bones, 8);
      add('sclera', solid(ellipsoid(size * 0.3, size * 0.4, size * 0.3, lx, centre.y - size * 0.02, z + size * 0.5, 12), anime.pupil), bones, 8);
      add('sclera', solid(ellipsoid(size * 0.2, size * 0.2, size * 0.08, lx + s * size * 0.2, centre.y + size * 0.32, z + size * 0.74, 10), '#ffffff'), bones, 8);
      add('sclera', solid(ellipsoid(size * 0.09, size * 0.09, size * 0.05, lx - s * size * 0.18, centre.y - size * 0.3, z + size * 0.72, 8), '#ffffff'), bones, 8);
      continue;
    }
    add('sclera', solid(ellipsoid(size, size * 1.1, size * 0.62, x, centre.y, z, 14), '#f3efe4'), bones, 8);
    add('eye', solid(ellipsoid(size * 0.62, size * 0.72, size * 0.4, x + s * size * 0.06, centre.y - size * 0.06, z + size * 0.4, 12), '#000000'), bones, 8);
    add('sclera', solid(ellipsoid(size * 0.17, size * 0.17, size * 0.08, x + s * size * 0.2, centre.y + size * 0.3, z + size * 0.74, 8), '#ffffff'), bones, 8);
  }
}

/**
 * A fire signature: a glowing teardrop with three tongues licking up and back, `size` m tall,
 * at `at`, riding `bones`. `lean` tips it back (radians).
 */
export function addFlame(add, at, size, bones, color, lean = 0.35) {
  add('glow', solid(ellipsoid(size * 0.45, size * 0.55, size * 0.45, at.x, at.y + size * 0.35, at.z - size * 0.1, 12), color), bones, 8);
  for (let i = 0; i < 3; i += 1) {
    const a = (i - 1) * 0.5;
    const tongue = new THREE.ConeGeometry(size * (0.32 - Math.abs(a) * 0.1), size * (1.5 - Math.abs(a) * 0.5), 8).translate(0, size * 0.7, 0);
    tongue.rotateZ(a).rotateX(-lean).translate(at.x, at.y + size * 0.45, at.z - size * 0.1);
    add('glow', solid(tongue, color), bones, 8);
  }
}

/** Orients a +Y-pointing primitive along `dir` and moves it to `at`. */
export function aim(geo, dir, at) {
  geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), dir.clone().normalize()));
  geo.translate(at.x, at.y, at.z);
  return geo;
}

export const emptyPieces = () => ({ body: [], eye: [], accent: [], sclera: [], wing: [], glow: [], sculpt: [] });

/** Body pieces with a distance description wait for the sculpt; everything else skins now. */
export const adder = (rig, pieces) => {
  const add = (m, geo, bones, falloff = 4) => {
    if (m === 'body' && geo.userData.sdf && pieces.sculpt) pieces.sculpt.push({ geo: part(geo), bones, falloff });
    else pieces[m].push(skin(part(geo), rig, bones, falloff));
  };
  add.pieces = pieces;
  return add;
};

// Sculpted bodies are cached per species (keyed by its shared material set), so only the first
// creature of a species pays for the sculpt.
const sculpted = new WeakMap();

// While set, bodies are not sculpted: their pieces are skinned as they are. buildCreature sets it
// for a species whose authored model replaces the body anyway - the sculpt was ~340 ms per species
// at boot (11.6 s of a 19.6 s warm-up, measured 2026-11-09) and was thrown away by useModel.
let skipSculpt = false;
export function withoutSculpt(fn) {
  skipSculpt = true;
  try { return fn(); } finally { skipSculpt = false; }
}

/** Sculpts the body pieces into one surface, then assembles the rig's skinned meshes. */
export function assemble(rig, pieces, mats) {
  const { sculpt, face, ...rest } = pieces;
  if (sculpt && sculpt.length && skipSculpt) {
    rest.body = [...sculpt.map((s) => skin(s.geo, rig, s.bones, s.falloff)), ...rest.body];
  } else if (sculpt && sculpt.length) {
    let done = sculpted.get(mats);
    if (!done) {
      // A species can ask for a finer sculpt grid (smoother joins) with its own `sculpt` block.
      done = sculptBody(sculpt, rig, { ...style.sculpt, ...(mats.spec?.sculpt || {}) });
      sculpted.set(mats, done);
    }
    const loose = done.geo ? done.small : sculpt.map((_, i) => i);
    rest.body = [...(done.geo ? [done.geo] : []), ...loose.map((i) => skin(sculpt[i].geo, rig, sculpt[i].bones, sculpt[i].falloff)), ...rest.body];
  }
  const out = assembleRig(rig, rest, mats);
  out.sculptStats = sculpted.get(mats)?.stats ?? null;
  if (face && mats.spec) out.group.userData.face = buildFace(rig, face, mats, mats.spec, out.meshes.body?.geometry ?? null);
  return out;
}

/**
 * The body material for a species with an authored model (CREATURE-PLAN CD6): the same stylized
 * surface and rim as the procedural body, but coloured and normal-mapped from the baked textures.
 */
export function modelMaterial(spec, map, nmap, emap = null, forged = false) {
  // a forged (mesh-forge) model carries its own paint: the species' sheen and rim colours were tuned for the old
  // procedural colours and tint it (Lunavore's lavender rim turned its white fur purple, 2026-10-30), so neutral
  const set = creatureMaterials(spec);
  if (set.model) return set.model;
  const finish = spec.finish || {};
  const m = new THREE.MeshPhysicalNodeMaterial({
    roughness: finish.roughness ?? 0.8, metalness: 0, sheen: finish.sheen ?? 0.3, sheenRoughness: 0.6,
    sheenColor: new THREE.Color(forged ? '#ffffff' : spec.colors.body), specularIntensity: finish.specular ?? style.creatureSpecular,
  });
  m.colorNode = vec4(texture(map, uv()).rgb.mul(brush(bindPosition, 'creature', bindNormal)), 1);
  // a forged model's baked normal map lights one side wrong and washes it white (Lunavore, 2026-10-30): its paint
  // already carries the detail
  if (!forged) m.normalNode = normalMap(texture(nmap, uv()));
  stylize(m);
  const viewDir = normalize(vec3(0).sub(positionView));
  const fresnel = pow(float(1).sub(clamp(dot(normalView, viewDir), 0, 1)), 3);
  const rim = uniform(new THREE.Color(forged ? '#ffffff' : spec.colors.rim)).mul(fresnel).mul(set.rimStrength);
  // Baked glow (tools/blender/bake.py): fronds, seams and coals light up, pulsing gently.
  m.emissiveNode = emap ? rim.add(texture(emap, uv()).rgb.mul(sin(time.mul(2.3)).mul(0.25).add(1.6))) : rim;
  set.model = m;
  return m;
}

// One material set per species, shared by every creature of that species. Every per-species
// value is a uniform, so all species compile to the same few shaders: colours baked into shader
// code as constants gave each species its own GPU pipelines, and the 12-creature lineup stalled
// the renderer for over 30 s while they compiled.
const materialSets = new Map();

/**
 * Body with a low grazing-angle rim; eyes with a hint of iris glow; accent parts that can glow
 * (spec.glowAccent) or pulse (spec.pulseAccent); translucent wings; and pure emissive glow for
 * lanterns and magma.
 */
export function creatureMaterials(spec) {
  const cached = materialSets.get(spec);
  if (cached) return cached;
  const u = {
    rim: uniform(new THREE.Color(spec.colors.rim)),
    rimStrength: uniform(spec.rim ?? 0.15),
    eye: uniform(new THREE.Color(spec.colors.eye)),
    eyeGlow: uniform(spec.eyeGlow ?? 0.4),
    accent: uniform(new THREE.Color(spec.colors.accent)),
    accentGlow: uniform(spec.glowAccent ?? 0),
    pulseRate: uniform(spec.pulseAccent ?? 0),
    pulseDepth: uniform(spec.pulseAccent ? 0.35 : 0),
    pulseBase: uniform(spec.pulseAccent ? 0.85 : 1),
    wingOpacity: uniform(spec.wingOpacity ?? 0.9),
    wingGlow: uniform(spec.wingGlow ?? 0),
    glow: uniform(new THREE.Color(spec.colors.glow || spec.colors.accent)),
  };
  const fur = spec.skin !== 'smooth';
  // Skin pattern: every species runs the same four masks, weighted by its own uniforms, so a
  // pattern never adds a shader. Scales are Worley cell borders, fur is streaked noise, spots and
  // stripes are thresholded noise; all on bind-pose position so they ride the body.
  const pat = { ...style.patterns.default, ...(style.patterns[spec.id] || {}) };
  const pu = {
    scales: uniform(pat.scales ?? 0), fur: uniform(pat.fur ?? (fur ? style.patterns.furDefault : 0)),
    spots: uniform(pat.spots ?? 0), stripes: uniform(pat.stripes ?? 0),
    scale: uniform(pat.scale), color: uniform(new THREE.Color(spec.colors[pat.color] || pat.color || spec.colors.back)),
  };
  const bp = positionGeometry.mul(pu.scale);
  const cells = mx_worley_noise_vec2(bp);
  const scaleMask = float(1).sub(smoothstep(0.0, 0.14, cells.y.sub(cells.x)));
  const furMask = mx_noise_float(vec3(bp.x.mul(0.35), bp.y.mul(2.5), bp.z.mul(0.35))).mul(0.5).add(0.5);
  const spotMask = smoothstep(0.42, 0.5, mx_noise_float(bp.mul(0.3)));
  const stripeMask = smoothstep(0.55, 0.8, sin(bp.z.mul(0.9).add(mx_noise_float(bp.mul(0.2)).mul(2.2))));
  const patternMask = scaleMask.mul(pu.scales).add(furMask.mul(pu.fur)).add(spotMask.mul(pu.spots)).add(stripeMask.mul(pu.stripes)).clamp(0, 1);
  const skinColor = mix(vertexColor().rgb, pu.color, patternMask);
  // Clearcoat stays faint: at 0.4 a dark smooth head mirrored the noon sky and read as white.
  // `finish` lets a species soften its surface (CREATURE-PLAN quality pass): matte fur, no sky glare.
  const finish = spec.finish || {};
  const body = new THREE.MeshPhysicalNodeMaterial({
    roughness: finish.roughness ?? (fur ? 0.8 : 0.52),
    metalness: 0,
    sheen: finish.sheen ?? (fur ? 0.3 : 0),
    sheenRoughness: 0.6,
    sheenColor: new THREE.Color(spec.colors.body),
    clearcoat: fur ? 0 : 0.12,
    clearcoatRoughness: 0.45,
    specularIntensity: finish.specular ?? style.creatureSpecular,
  });
  body.colorNode = vec4(skinColor.mul(brush(bindPosition, 'creature', bindNormal)), 1);
  stylize(body);
  const viewDir = normalize(vec3(0).sub(positionView));
  const fresnel = pow(float(1).sub(clamp(dot(normalView, viewDir), 0, 1)), 3);
  body.emissiveNode = u.rim.mul(fresnel).mul(u.rimStrength);

  const eye = new THREE.MeshStandardNodeMaterial({ roughness: 0.12 });
  eye.colorNode = color('#0d0b0a');
  eye.emissiveNode = u.eye.mul(u.eyeGlow);

  const sclera = new THREE.MeshStandardNodeMaterial({ roughness: 0.22 });
  sclera.colorNode = vec4(vertexColor().rgb, 1);

  const accent = new THREE.MeshPhysicalNodeMaterial({ roughness: 0.58, clearcoat: 0.08, clearcoatRoughness: 0.5, specularIntensity: style.creatureSpecular });
  accent.colorNode = vec4(vertexColor().rgb.mul(brush(bindPosition, 'creature', bindNormal)), 1);
  stylize(accent);
  const pulse = sin(time.mul(u.pulseRate)).mul(u.pulseDepth).add(u.pulseBase);
  accent.emissiveNode = u.accent.mul(u.accentGlow).mul(pulse);

  const wing = new THREE.MeshPhysicalNodeMaterial({
    roughness: 0.55, metalness: 0, side: THREE.DoubleSide, transparent: true, depthWrite: false,
    sheen: 0.6, sheenColor: new THREE.Color(spec.colors.wingSpot || spec.colors.accent),
  });
  wing.colorNode = vec4(vertexColor().rgb, 1);
  stylize(wing);
  wing.opacityNode = u.wingOpacity;
  wing.emissiveNode = vertexColor().rgb.mul(u.wingGlow);

  const glow = new THREE.MeshBasicNodeMaterial();
  glow.colorNode = u.glow.mul(sin(time.mul(2.1)).mul(0.25).add(1.6));

  const set = { body, eye, accent, sclera, wing, glow, rimStrength: u.rimStrength, spec };
  materialSets.set(spec, set);
  return set;
}
