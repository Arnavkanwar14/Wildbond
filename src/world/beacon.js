// The shrine beacon (NEXT-LEVEL G2): a tall, thin pillar of light over the Sealed Shrine, so the
// game's destination reads from anywhere in the valley. One quad, turned to the camera about the
// world's up axis in the vertex shader, no fog. It is alpha-blended, not additive: light added
// to a noon sky only whitens it (a faint hairline), while a gold column laid over it reads; in the
// dark the two look the same. Three stacked bands flicker slowly while
// the seal is cracked; the top band left goes out with each main gate opened, and once Vaelgrim is
// calmed the whole pillar settles to one steady glow. Never frustum-culled, so its one pipeline
// compiles in the first frames under the loading screen. Tuning: data/landmarks.json shrine.beacon.
import * as THREE from 'three/webgpu';
import {
  uv, time, float, vec3, mix, smoothstep, pow, abs, fract, floor, sin, max, color, uniform, varying,
  positionLocal, cameraWorldMatrix, cameraPosition,
} from 'three/tsl';

const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export function buildBeacon(cfg, base) {
  const geo = new THREE.PlaneGeometry(1, 1);
  geo.translate(0, 0.5, 0);
  const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
  mat.fog = false;   // the pillar is light: distance haze must not grey it out

  const uLit = uniform(cfg.bands);   // bands still alight, eased
  const uCalm = uniform(0);          // 0 cracked seal, 1 calmed
  const uGain = uniform(cfg.gain.day);

  // Vertex: the quad's width runs along the camera's right axis flattened to the ground plane, and
  // never gets thinner on screen than minAngle of the distance; it dims as the camera closes in.
  const dist = cameraPosition.xz.sub(vec3(base.x, base.y, base.z).xz).length();
  const right = cameraWorldMatrix.element(0).xyz.mul(vec3(1, 0, 1)).normalize();
  const width = max(float(cfg.width), dist.mul(cfg.minAngle));
  mat.positionNode = right.mul(positionLocal.x.mul(width)).add(vec3(0, positionLocal.y.mul(cfg.height), 0));
  const near = varying(mix(float(cfg.near.floor), float(1), smoothstep(cfg.near.from, cfg.near.to, dist)));

  // Fragment: a bright core inside a soft halo across; bands up the height.
  const p = uv();
  const a = abs(p.x.sub(0.5)).mul(2).clamp();
  const across = pow(float(1).sub(a), cfg.halo.power).mul(cfg.halo.amount).add(float(1).sub(smoothstep(0, cfg.core, a)));
  const b = p.y.mul(cfg.bands);
  const idx = floor(b);
  const f = fract(b);
  const band = smoothstep(0, cfg.gap, f).mul(float(1).sub(smoothstep(1 - cfg.gap, 1, f)));
  const alight = mix(float(cfg.ghost), float(1), uLit.sub(idx).clamp());
  const F = cfg.flicker;
  const wave = sin(time.mul(F.speed).add(idx.mul(2.1))).mul(0.5).add(0.5).mul(sin(time.mul(F.speed * 0.37).add(idx.mul(1.3))).mul(0.5).add(0.5));
  const cracked = band.mul(alight).mul(float(1).sub(wave.mul(F.amount)));
  const shape = mix(cracked, float(cfg.calm.level), uCalm);
  const fade = smoothstep(0, cfg.fade.base, p.y).mul(float(1).sub(smoothstep(1 - cfg.fade.top, 1, p.y)));
  mat.colorNode = mix(mix(color(cfg.colors.base), color(cfg.colors.top), p.y), color(cfg.calm.color), uCalm).mul(uGain);
  mat.opacityNode = shape.mul(across).mul(fade).mul(near).clamp();

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'beacon';
  mesh.position.copy(base);
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;

  const state = { lit: cfg.bands, calm: 0, started: false };
  /** Per frame: bands follow the opened gates, the glow follows the guardian, gain follows the sun. */
  const update = (dt, flags, elevation) => {
    const open = cfg.gates.filter((id) => flags.gates?.[id]).length;
    state.lit = Math.max(0, cfg.bands - open);
    state.calm = flags.guardianCalmed ? 1 : 0;
    const k = state.started ? Math.min(1, dt * cfg.ease) : 1;
    state.started = true;
    uLit.value += (state.lit - uLit.value) * k;
    uCalm.value += (state.calm - uCalm.value) * k;
    uGain.value = cfg.gain.night + (cfg.gain.day - cfg.gain.night) * sstep(cfg.gain.elevation[0], cfg.gain.elevation[1], elevation);
  };
  /** Follows a game from now on: updated as the mesh is drawn (every frame, in every mode). */
  const watch = (game) => {
    let last = performance.now();
    mesh.onBeforeRender = () => {
      const now = performance.now();
      update(Math.min(0.1, (now - last) / 1000), game.flags, game.sky.elevation);
      last = now;
    };
  };
  return { mesh, update, watch, state, base: base.clone(), height: cfg.height, uniforms: { lit: uLit, calm: uCalm, gain: uGain } };
}
