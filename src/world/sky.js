// Sky, sun, moon, ambient light, fog and image-based lighting, all driven by one clock.
//
// The physical sky (SkyMesh, with its own clouds) is re-rendered into a prefiltered
// environment map every few seconds, so materials are lit by the actual sky at every hour -
// warm at dusk, blue at night - instead of by a fixed ambient colour.
import * as THREE from 'three/webgpu';
import { SkyMesh } from 'three/addons/objects/SkyMesh.js';
import render from '../../data/render.json';
import cfg from '../../data/daynight.json';

/** Samples a [[elevation, value], ...] ramp; values are hex colours or numbers. */
function ramp(stops, elevation) {
  if (elevation <= stops[0][0]) return stops[0][1];
  const last = stops[stops.length - 1];
  if (elevation >= last[0]) return last[1];
  for (let i = 1; i < stops.length; i += 1) {
    const [e1, v1] = stops[i];
    if (elevation <= e1) {
      const [e0, v0] = stops[i - 1];
      const t = (elevation - e0) / (e1 - e0);
      if (typeof v0 === 'number') return v0 + (v1 - v0) * t;
      return new THREE.Color(v0).lerp(new THREE.Color(v1), t).getStyle();
    }
  }
  return last[1];
}

function applySkyUniforms(sky) {
  const s = render.sky;
  sky.turbidity.value = s.turbidity;
  sky.rayleigh.value = s.rayleigh;
  sky.mieCoefficient.value = s.mieCoefficient;
  sky.mieDirectionalG.value = s.mieDirectionalG;
  sky.cloudCoverage.value = s.cloudCoverage;
  sky.cloudDensity.value = s.cloudDensity;
  sky.cloudElevation.value = s.cloudElevation;
  sky.cloudScale.value = s.cloudScale;
  sky.cloudSpeed.value = s.cloudSpeed;
}

export class Sky {
  constructor(gfx) {
    this.gfx = gfx;
    const { scene, renderer } = gfx;

    this.dome = new SkyMesh();
    this.dome.scale.setScalar(4500);
    applySkyUniforms(this.dome);
    scene.add(this.dome);

    // One directional light plays sun by day and moon by night; two shadowed lights would
    // double the shadow cost for a moment of crossover nobody sees.
    this.light = new THREE.DirectionalLight(0xffffff, 1);
    this.light.castShadow = true;
    const sh = render.shadow;
    this.light.shadow.mapSize.set(sh.mapSize, sh.mapSize);
    this.light.shadow.bias = sh.bias;
    this.light.shadow.normalBias = sh.normalBias;
    this.light.shadow.radius = 2;
    Object.assign(this.light.shadow.camera, { left: -sh.span, right: sh.span, top: sh.span, bottom: -sh.span, near: 1, far: 600 });
    this.light.shadow.camera.updateProjectionMatrix();
    scene.add(this.light, this.light.target);

    this.ambient = new THREE.HemisphereLight(0xffffff, 0x444444, 0.6);
    scene.add(this.ambient);

    scene.fog = new THREE.FogExp2(new THREE.Color(render.fog.color), render.fog.density);

    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.envScene = new THREE.Scene();
    this.envDome = new SkyMesh();
    this.envDome.scale.setScalar(4500);
    applySkyUniforms(this.envDome);
    this.envScene.add(this.envDome);
    this.envTarget = null;
    this.sinceEnv = Infinity;

    this.hour = cfg.startHour;
    this.sunDir = new THREE.Vector3();
    this.focus = new THREE.Vector3();
  }

  /** Game hours advance at dayLengthMinutes real minutes per 24 hours. */
  advance(dt) {
    this.hour = (this.hour + (24 * dt) / (cfg.dayLengthMinutes * 60)) % 24;
    this.sinceEnv += dt;
  }

  get elevation() {
    return cfg.maxSunElevation * Math.sin(((this.hour - 6) / 12) * Math.PI);
  }

  get isNight() { return this.elevation < -2; }

  /** Recomputes every sky-driven value for the current hour. Cheap; call every frame. */
  update(focus) {
    if (focus) this.focus.copy(focus);
    const elevation = this.elevation;
    const azimuth = cfg.azimuthOffset + ((this.hour - 6) / 12) * 180;
    const phi = THREE.MathUtils.degToRad(90 - elevation);
    const theta = THREE.MathUtils.degToRad(azimuth);
    this.sunDir.setFromSphericalCoords(1, phi, theta);
    this.dome.sunPosition.value.copy(this.sunDir);

    const night = elevation < -1;
    // At night the light swings to the moon, opposite the sun and a little higher.
    const lightDir = night
      ? this.sunDir.clone().negate().setY(Math.max(0.35, -this.sunDir.y)).normalize()
      : this.sunDir;
    this.light.color.set(night ? cfg.moonColor : ramp(cfg.sunColor, elevation));
    this.light.intensity = night ? ramp(cfg.moonIntensity, elevation) : ramp(cfg.sunIntensity, elevation);
    this.light.position.copy(this.focus).addScaledVector(lightDir, 260);
    this.light.target.position.copy(this.focus);
    this.light.target.updateMatrixWorld();

    this.ambient.color.set(ramp(cfg.skyAmbient, elevation));
    this.ambient.groundColor.set(ramp(cfg.groundAmbient, elevation));
    this.ambient.intensity = ramp(cfg.ambientIntensity, elevation);

    const scene = this.gfx.scene;
    scene.fog.color.set(ramp(cfg.fogColor, elevation));
    scene.fog.density = ramp(cfg.fogDensity, elevation);
    scene.environmentIntensity = ramp(cfg.envIntensity, elevation);
    this.gfx.renderer.toneMappingExposure = ramp(cfg.exposure, elevation);

    if (this.sinceEnv >= cfg.envRefreshSeconds) this.refreshEnvironment();
  }

  refreshEnvironment() {
    this.sinceEnv = 0;
    this.envDome.sunPosition.value.copy(this.sunDir);
    const next = this.pmrem.fromScene(this.envScene, 0.04);
    const scene = this.gfx.scene;
    const old = this.envTarget;
    scene.environment = next.texture;
    this.envTarget = next;
    if (old) old.dispose();
  }

  /** "16:54" style clock for the overlay. */
  clock() {
    const h = Math.floor(this.hour);
    const m = Math.floor((this.hour - h) * 60);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }
}
