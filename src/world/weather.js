// Weather (HANDOFF F1): clear, overcast, rain or mist, chosen per zone by weight and held for a
// few minutes, blending over `transitionSeconds`. The blend drives the sky's light, fog and
// exposure (applied after the sky computes its hour), a wetness uniform the terrain darkens and
// polishes by, and rain streaks drawn around the camera entirely in the vertex shader.
// `state` is the dominant weather, which battles record: Scaldrin evolves from wins in the rain.
import * as THREE from 'three/webgpu';
import {
  uniform, attribute, time, float, vec3, fract, cameraPosition, cameraWorldMatrix,
  positionLocal, smoothstep, uv, color,
} from 'three/tsl';
import { mulberry32 } from './noise.js';
import cfg from '../../data/weather.json';
import render from '../../data/render.json';

/** 0..1 how wet the ground is; the terrain material reads it. */
export const wetness = uniform(0);

const STATES = Object.keys(cfg.states);

export class Weather {
  constructor(scene) {
    this.rng = mulberry32(cfg.seed);
    this.state = 'clear';
    this.from = { ...cfg.states.clear };
    this.to = { ...cfg.states.clear };
    this.blend = 1;
    this.left = cfg.minutes[0] * 60 * this.rng();
    this.mix = { ...cfg.states.clear };
    this.rainAmount = uniform(0);
    this.wetTarget = 0;
    this.rain = this.buildRain();
    scene.add(this.rain);
  }

  /** Starts blending toward `name` now, and holds it for a fresh spell. */
  force(name, instant = false) {
    this.from = { ...this.mix };
    this.to = { ...cfg.states[name] };
    this.state = name;
    this.blend = instant ? 1 : 0;
    this.left = (cfg.minutes[0] + this.rng() * (cfg.minutes[1] - cfg.minutes[0])) * 60;
    if (instant) this.mix = { ...this.to };
  }

  pick(zoneId) {
    const weights = cfg.zones[zoneId] ?? cfg.zones.default;
    const total = STATES.reduce((s, k) => s + (weights[k] ?? 0), 0);
    let roll = this.rng() * total;
    for (const k of STATES) { roll -= weights[k] ?? 0; if (roll <= 0) return k; }
    return 'clear';
  }

  update(dt, zoneId) {
    this.left -= dt;
    if (this.left <= 0) this.force(this.pick(zoneId));
    this.blend = Math.min(1, this.blend + dt / cfg.transitionSeconds);
    const t = THREE.MathUtils.smoothstep(this.blend, 0, 1);
    for (const k of Object.keys(this.to)) this.mix[k] = THREE.MathUtils.lerp(this.from[k], this.to[k], t);
    this.rainAmount.value = this.mix.rain;
    this.rain.visible = this.mix.rain > 0.01;
    // The ground wets quickly in rain and dries slowly after.
    const rate = this.mix.rain > wetness.value ? cfg.wetRate : cfg.dryRate;
    wetness.value += (this.mix.rain - wetness.value) * Math.min(1, dt * rate);
  }

  /** Called by the sky after it sets its hour's light, fog and exposure. */
  apply(sky) {
    const m = this.mix;
    sky.light.intensity *= m.sun;
    sky.ambient.intensity *= m.ambient;
    const fog = sky.gfx.scene.fog;
    // A floor, not only a multiplier: the clear-noon density is so light that 7x of it was 4% at 30 m.
    fog.density = Math.max(fog.density * m.fog, m.fogFloor);
    fog.color.lerp(new THREE.Color(cfg.fogColor), m.grey);
    sky.gfx.renderer.toneMappingExposure *= m.exposure;
    // Cloud cover over the whole dome (and the lighting it bakes), so a rainy sky is grey.
    for (const dome of [sky.dome, sky.envDome]) {
      dome.cloudCoverage.value = THREE.MathUtils.lerp(render.sky.cloudCoverage, cfg.cloudCoverage, m.clouds);
      dome.cloudDensity.value = THREE.MathUtils.lerp(render.sky.cloudDensity, cfg.cloudDensity, m.clouds);
    }
  }

  /** Rain: `count` streaks in a box around the camera, each falling and wrapping on its own seed. */
  buildRain() {
    const R = cfg.rain;
    const base = new THREE.PlaneGeometry(R.width, R.length);
    const geo = new THREE.InstancedBufferGeometry();
    geo.copy(base);
    geo.instanceCount = R.count;
    const seeds = new Float32Array(R.count * 3);
    for (let i = 0; i < seeds.length; i += 1) seeds[i] = this.rng();
    geo.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds, 3));
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    const s = attribute('seed', 'vec3');
    const box = float(R.box);
    // A cell of the box that follows the camera; each streak wraps inside it, so rain never ends.
    const fall = fract(s.y.sub(time.mul(R.speed).mul(s.x.mul(0.3).add(0.85)).div(R.box)));
    const local = vec3(s.x, fall, s.z).mul(box).sub(box.mul(0.5));
    const wrapped = fract(local.sub(cameraPosition).div(box)).mul(box).add(cameraPosition).sub(box.mul(0.5));
    // Streaks are slanted by the wind and face the camera sideways only (they stay vertical).
    const right = cameraWorldMatrix.element(0).xyz;
    const lean = vec3(R.wind, 0, R.wind * 0.4);
    const corner = right.mul(positionLocal.x).add(vec3(0, 1, 0).add(lean).mul(positionLocal.y));
    mat.positionNode = vec3(wrapped.x, local.y.add(cameraPosition.y), wrapped.z).add(corner);
    mat.colorNode = color(R.color);
    const edge = smoothstep(0.0, 0.5, uv().x).mul(smoothstep(1.0, 0.5, uv().x));
    mat.opacityNode = edge.mul(uv().y).mul(this.rainAmount).mul(R.opacity);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.name = 'rain';
    mesh.renderOrder = 3;
    return mesh;
  }
}
