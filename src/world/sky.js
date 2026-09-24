// Sky, sun, moon, ambient light, fog and image-based lighting, all driven by one clock.
//
// The physical sky (SkyMesh, with its own clouds) is re-rendered into a prefiltered
// environment map every few seconds, so materials are lit by the actual sky at every hour -
// warm at dusk, blue at night - instead of by a fixed ambient colour. SkyMesh goes black once
// the sun is below the horizon, so a twilight dome, stars and a moon cover the night.
// Shadows are cascaded: three maps split along the view, so the apprentice is crisp at 4 m
// and hills still shadow at 200 m.
import * as THREE from 'three/webgpu';
import { SkyMesh } from 'three/addons/objects/SkyMesh.js';
import { CSMShadowNode } from 'three/addons/csm/CSMShadowNode.js';
import {
  uniform, vec3, vec4, float, color, positionWorld, cameraPosition, normalize, max, exp, mix, smoothstep, dot,
  attribute, sin, time, uv, length,
} from 'three/tsl';
import render from '../../data/render.json';
import cfg from '../../data/daynight.json';
import { smoothstep as sstep, mulberry32 } from './noise.js';
import { style } from '../render/stylized.js';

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
    const { scene, renderer, camera } = gfx;
    const tw = cfg.twilight;

    this.dome = new SkyMesh();
    this.dome.scale.setScalar(4500);
    applySkyUniforms(this.dome);
    scene.add(this.dome);

    // Twilight: a gradient dome that fades in as the sun sets and out as true night settles.
    // It follows the camera and sits inside the far plane, unlike SkyMesh.
    this.uTwilight = uniform(0);
    this.uSunDir = uniform(new THREE.Vector3(0, 1, 0));
    const twMat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    twMat.fog = false;
    const dir = normalize(positionWorld.sub(cameraPosition));
    const up = max(dir.y, 0);
    const band = exp(up.mul(-tw.falloff));
    const toward = max(dot(normalize(vec3(dir.x, 0, dir.z)), normalize(vec3(this.uSunDir.x, 0, this.uSunDir.z))), 0);
    const glow = mix(color(tw.zenith), color(tw.horizon), band).mul(toward.mul(tw.sunBias).add(1 - tw.sunBias));
    twMat.colorNode = vec4(glow.mul(this.uTwilight).mul(smoothstep(-0.12, 0.02, dir.y)), 1);
    this.twilight = new THREE.Mesh(new THREE.SphereGeometry(tw.radius, 32, 16), twMat);
    this.twilight.renderOrder = -1;
    this.twilight.frustumCulled = false;
    scene.add(this.twilight);

    // Stars: a fixed dome of points that twinkle, visible only in deep night.
    const st = cfg.stars;
    const rng = mulberry32(st.seed);
    const pos = new Float32Array(st.count * 3);
    const seed = new Float32Array(st.count);
    for (let i = 0; i < st.count; i += 1) {
      const y = rng() * 0.95 + 0.05;
      const r = Math.sqrt(1 - y * y);
      const a = rng() * Math.PI * 2;
      pos[i * 3] = Math.cos(a) * r * tw.radius * 0.98;
      pos[i * 3 + 1] = y * tw.radius * 0.98;
      pos[i * 3 + 2] = Math.sin(a) * r * tw.radius * 0.98;
      seed[i] = rng();
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    starGeo.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
    this.uStars = uniform(0);
    const starMat = new THREE.PointsNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: false });
    starMat.fog = false;
    const s = attribute('seed', 'float');
    const twinkle = sin(time.mul(s.mul(3).add(1.5)).add(s.mul(40))).mul(0.25).add(0.75);
    starMat.sizeNode = float(st.size).mul(s.mul(1.2).add(0.6));
    starMat.colorNode = vec4(color(st.color).mul(twinkle).mul(this.uStars).mul(s.mul(0.7).add(0.3)), 1);
    this.stars = new THREE.Points(starGeo, starMat);
    this.stars.frustumCulled = false;
    scene.add(this.stars);

    // The moon: a soft disc that rises opposite the sun.
    const mn = cfg.moon;
    this.uMoon = uniform(0);
    const moonMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    moonMat.fog = false;
    const d = length(uv().sub(0.5)).mul(2);
    const disc = float(1).sub(smoothstep(0.86, 1.0, d));
    const halo = exp(d.mul(-2.2)).mul(0.25);
    moonMat.colorNode = vec4(color(mn.color).mul(disc.add(halo)).mul(this.uMoon), 1);
    this.moon = new THREE.Mesh(new THREE.PlaneGeometry(mn.size, mn.size), moonMat);
    this.moon.frustumCulled = false;
    scene.add(this.moon);

    // One directional light plays sun by day and moon by night; two shadowed lights would
    // double the shadow cost for a moment of crossover nobody sees.
    this.light = new THREE.DirectionalLight(0xffffff, 1);
    this.light.castShadow = true;
    const sh = render.shadow;
    this.light.shadow.mapSize.set(sh.mapSize, sh.mapSize);
    this.light.shadow.bias = sh.bias;
    this.light.shadow.normalBias = sh.normalBias;
    this.light.shadow.radius = 2;
    this.light.shadow.camera.near = 1;
    this.light.shadow.camera.far = 600;
    if (sh.cascades > 1) {
      this.csm = new CSMShadowNode(this.light, { cascades: sh.cascades, maxFar: sh.maxFar, mode: 'practical', lightMargin: sh.lightMargin });
      this.csm.camera = camera;
      this.light.shadow.shadowNode = this.csm;
    } else {
      Object.assign(this.light.shadow.camera, { left: -sh.maxFar / 3, right: sh.maxFar / 3, top: sh.maxFar / 3, bottom: -sh.maxFar / 3 });
      this.light.shadow.camera.updateProjectionMatrix();
    }
    scene.add(this.light, this.light.target);
    gfx.onResize?.(() => this.csm?.updateFrustums());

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
    this.moonDir = new THREE.Vector3();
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
    this.uSunDir.value.copy(this.sunDir);
    style.sunDir.value.copy(this.sunDir);

    const night = elevation < -1;
    // At night the light swings to the moon, opposite the sun and a little higher.
    this.moonDir.copy(this.sunDir).negate().setY(Math.max(0.35, -this.sunDir.y)).normalize();
    const lightDir = night ? this.moonDir : this.sunDir;
    this.light.color.set(night ? cfg.moonColor : ramp(cfg.sunColor, elevation));
    this.light.intensity = night ? ramp(cfg.moonIntensity, elevation) : ramp(cfg.sunIntensity, elevation);
    this.light.position.copy(this.focus).addScaledVector(lightDir, 260);
    this.light.target.position.copy(this.focus);
    this.light.target.updateMatrixWorld();

    this.ambient.color.set(ramp(cfg.skyAmbient, elevation));
    // The shade side of every stylized surface takes the sky's colour.
    style.coolTint.value.set(ramp(cfg.skyAmbient, elevation));
    this.ambient.groundColor.set(ramp(cfg.groundAmbient, elevation));
    this.ambient.intensity = ramp(cfg.ambientIntensity, elevation);

    const scene = this.gfx.scene;
    scene.fog.color.set(ramp(cfg.fogColor, elevation));
    scene.fog.density = ramp(cfg.fogDensity, elevation);
    scene.environmentIntensity = ramp(cfg.envIntensity, elevation);
    this.gfx.renderer.toneMappingExposure = ramp(cfg.exposure, elevation);
    this.weather?.apply(this);

    // Twilight, stars and moon follow the camera so they always sit inside the far plane.
    const cam = this.gfx.camera.position;
    const tw = cfg.twilight;
    this.uTwilight.value = tw.strength * (1 - sstep(tw.fadeOut[0], tw.fadeOut[1], -elevation)) * sstep(tw.fadeIn[1], tw.fadeIn[0], -elevation);
    this.uStars.value = sstep(cfg.stars.appear[0], cfg.stars.appear[1], -elevation);
    this.uMoon.value = cfg.moon.strength * sstep(cfg.moon.appear[0], cfg.moon.appear[1], -elevation);
    // Invisible pieces are skipped entirely: a full-screen dome costs about 2 ms even at zero.
    this.twilight.visible = this.uTwilight.value > 0.001;
    this.stars.visible = this.uStars.value > 0.001;
    this.moon.visible = this.uMoon.value > 0.001;
    this.twilight.position.copy(cam);
    this.stars.position.copy(cam);
    this.moon.position.copy(cam).addScaledVector(this.moonDir, cfg.moon.distance);
    this.moon.lookAt(cam);

    if (this.sinceEnv >= cfg.envRefreshSeconds) this.refreshEnvironment();
  }

  refreshEnvironment() {
    this.sinceEnv = 0;
    this.envDome.sunPosition.value.copy(this.sunDir);
    // Render into the same target every time. A new texture each refresh changed every
    // material's environment binding, so the whole scene rebuilt its shader nodes every 4 s
    // (an 876 ms hitch, measured 2026-09-19).
    this.envTarget = this.pmrem.fromScene(this.envScene, 0.04, 0.1, 100, this.envTarget ? { renderTarget: this.envTarget } : {});
    this.gfx.scene.environment = this.envTarget.texture;
  }

  /** "16:54" style clock for the overlay. */
  clock() {
    const h = Math.floor(this.hour);
    const m = Math.floor((this.hour - h) * 60);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }
}
