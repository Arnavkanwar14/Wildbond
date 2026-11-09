// Battle effects: type-coloured particle bursts, an impact flash, the brace shield and the Seal
// Card. One instanced mesh holds every particle, so a burst never adds a draw call or a shader
// mid-fight, and warmAt() lets boot compile all of it behind the loading screen.
import * as THREE from 'three/webgpu';
import {
  uv, vec3, vec4, float, uniform, abs, length, min, smoothstep, mix, color, positionView, normalView,
  normalize, dot, clamp, pow,
} from 'three/tsl';
import { stage } from './data.js';
import movefx from '../../data/movefx.json';

const P = stage.particles;
const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);
const m4 = new THREE.Matrix4();
const q = new THREE.Quaternion();
const e = new THREE.Euler();
const s3 = new THREE.Vector3();
const tmp = new THREE.Vector3();

export class Vfx {
  constructor(scene) {
    this.group = new THREE.Group();
    scene.add(this.group);

    const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
    const particleMat = new THREE.MeshBasicNodeMaterial(additive);
    particleMat.colorNode = vec4(vec3(P.glow), 1);
    this.mesh = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1, 0), particleMat, P.capacity);
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const white = new THREE.Color(1, 1, 1);
    for (let i = 0; i < P.capacity; i += 1) {
      this.mesh.setMatrixAt(i, HIDDEN);
      this.mesh.setColorAt(i, white);
    }
    this.group.add(this.mesh);
    this.parts = Array.from({ length: P.capacity }, () => ({
      alive: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(), color: new THREE.Color(),
      age: 0, life: 1, size: 0.04, gravity: 0, drag: 0, spin: 0, target: null,
    }));
    this.cursor = 0;

    this.flashColor = uniform(new THREE.Color(1, 1, 1));
    this.flashLevel = uniform(0);
    const flashMat = new THREE.MeshBasicNodeMaterial(additive);
    flashMat.colorNode = vec4(this.flashColor.mul(this.flashLevel), 1);
    this.flash = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 2), flashMat);
    this.flash.visible = false;
    this.flashT = -1;
    this.group.add(this.flash);

    this.shieldLevel = uniform(0);
    const shieldMat = new THREE.MeshBasicNodeMaterial({ ...additive, side: THREE.DoubleSide });
    const viewDir = normalize(vec3(0).sub(positionView));
    const rim = pow(float(1).sub(clamp(abs(dot(normalView, viewDir)), 0, 1)), 2);
    shieldMat.colorNode = vec4(color(stage.shield.color).mul(rim.add(0.12)).mul(this.shieldLevel), 1);
    // A ground shockwave: a flat ring that races out from the target's feet, in the move's colour.
    this.ringColor = uniform(new THREE.Color(1, 1, 1));
    this.ringLevel = uniform(0);
    const ringMat = new THREE.MeshBasicNodeMaterial({ ...additive, side: THREE.DoubleSide });
    const rr = length(uv().sub(0.5)).mul(2);
    const band = smoothstep(0.62, 0.86, rr).mul(float(1).sub(smoothstep(0.86, 1.0, rr)));
    ringMat.colorNode = vec4(this.ringColor.mul(band).mul(this.ringLevel), 1);
    this.ring = new THREE.Mesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), ringMat);
    this.ring.visible = false;
    this.ringT = -1;
    this.group.add(this.ring);

    this.shield = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), shieldMat);
    this.shield.visible = false;
    this.shieldT = -1;
    this.shieldStrength = 1;
    this.group.add(this.shield);

    // The Seal Card: dark face, gold border, and a seal ring that glows with the throw's timing.
    this.cardGlow = uniform(0.3);
    const cardMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.38, metalness: 0.25 });
    const u = uv();
    const edge = min(min(u.x, float(1).sub(u.x)), min(u.y, float(1).sub(u.y)));
    const border = float(1).sub(smoothstep(0.05, 0.08, edge));
    const ring = float(1).sub(smoothstep(0.012, 0.03, abs(length(u.sub(0.5)).sub(0.22))));
    const gold = color('#e2bd66');
    const teal = color('#5fd6c4');
    cardMat.colorNode = vec4(mix(mix(color('#0e1a1c'), gold, border), gold, ring.mul(0.6)), 1);
    cardMat.emissiveNode = teal.mul(ring).mul(this.cardGlow).add(gold.mul(border).mul(0.15));
    this.card = new THREE.Mesh(new THREE.BoxGeometry(...stage.card.size), cardMat);
    this.card.castShadow = true;
    this.card.visible = false;
    this.cardState = null;
    this.cardYaw = 0;
    this.group.add(this.card);
  }

  /** A burst of `count` particles of a preset (a type name, or bond / seal / heal / level). */
  burst(at, presetName, count, { toward = null } = {}) {
    const pr = P.presets[presetName] || P.presets.neutral;
    const c0 = new THREE.Color(pr.colors[0]);
    const c1 = new THREE.Color(pr.colors[1]);
    for (let n = 0; n < count; n += 1) {
      const p = this.parts[this.cursor];
      this.cursor = (this.cursor + 1) % this.parts.length;
      p.alive = true;
      p.age = 0;
      p.life = pr.life * (0.6 + Math.random() * 0.5);
      tmp.set(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1).normalize();
      p.pos.copy(at).addScaledVector(tmp, 0.06);
      tmp.y = Math.abs(tmp.y) * pr.up + tmp.y * 0.3;
      p.vel.copy(tmp).multiplyScalar(pr.speed * (0.4 + Math.random() * 0.6));
      p.color.copy(c0).lerp(c1, Math.random());
      p.size = pr.size * (0.6 + Math.random() * 0.8);
      p.gravity = pr.gravity;
      p.drag = pr.drag;
      p.spin = 4 + Math.random() * 8;
      p.target = toward;
    }
  }

  /**
   * A move's signature shape (data/movefx.json): particles emitted on a pattern around the target
   * rather than a random sphere - a fire coil, a leaf spiral, wind slashes, earth chunks, beams.
   * `ground` is the target's feet, for the shockwave ring; `from` is the attacker, for sweeps.
   */
  signature(at, ground, type, from, strength = 1) {
    const fx = movefx[type] || movefx.neutral;
    const pr = P.presets[type] || P.presets.neutral;
    const c0 = new THREE.Color(pr.colors[0]);
    const c1 = new THREE.Color(pr.colors[1]);
    const n = Math.round(fx.count * strength);
    const toward = tmp.subVectors(at, from).setY(0).normalize().clone();
    const side = new THREE.Vector3(-toward.z, 0, toward.x);
    for (let i = 0; i < n; i += 1) {
      const p = this.parts[this.cursor];
      this.cursor = (this.cursor + 1) % this.parts.length;
      const t = i / n;
      const a = t * Math.PI * 2 * (fx.turns ?? 1);
      p.alive = true;
      p.age = -t * (fx.stagger ?? 0);
      p.life = fx.life * (0.8 + Math.random() * 0.4);
      p.color.copy(c0).lerp(c1, Math.random());
      p.size = fx.size * (0.7 + Math.random() * 0.6);
      p.gravity = fx.gravity ?? 0;
      p.drag = fx.drag ?? 1;
      p.spin = 6 + Math.random() * 6;
      p.target = null;
      const r = fx.radius;
      if (fx.shape === 'coil') {
        // Rising helix around the target, spinning outward.
        p.pos.set(Math.cos(a) * r, t * fx.height - fx.height * 0.4, Math.sin(a) * r).add(at);
        p.vel.set(-Math.sin(a) * fx.speed, fx.rise, Math.cos(a) * fx.speed);
      } else if (fx.shape === 'slash') {
        // Arcs across the target: `turns` slashes, each a crescent tilted a different way.
        const k = i % Math.max(1, fx.slashes);
        const u = (Math.floor(i / fx.slashes) / Math.ceil(n / fx.slashes)) * 2 - 1;
        const tilt = (k - (fx.slashes - 1) / 2) * 0.7;
        p.pos.copy(at).addScaledVector(side, u * r).add(new THREE.Vector3(0, (1 - u * u) * r * 0.5 + tilt * u * r * 0.5, 0)).addScaledVector(toward, -0.1 * k);
        p.vel.copy(side).multiplyScalar(-u * fx.speed * 0.3).addScaledVector(toward, fx.speed);
      } else if (fx.shape === 'burst-up') {
        // Chunks thrown up out of the ground around the target's feet.
        p.pos.set(Math.cos(a) * r * Math.random(), 0.05, Math.sin(a) * r * Math.random()).add(ground);
        p.vel.set(Math.cos(a) * fx.speed * 0.4, fx.rise * (0.6 + Math.random() * 0.6), Math.sin(a) * fx.speed * 0.4);
      } else if (fx.shape === 'beams') {
        // Columns of light falling onto the target.
        const k = i % fx.beams;
        const ba = (k / fx.beams) * Math.PI * 2;
        p.pos.set(Math.cos(ba) * r, fx.height * (1 - Math.random()), Math.sin(ba) * r).add(ground);
        p.vel.set(0, -fx.speed, 0);
      } else if (fx.shape === 'sweep') {
        // A wave sheet sweeping through the target from the attacker's side.
        const u = Math.random() * 2 - 1;
        p.pos.copy(at).addScaledVector(toward, -r).addScaledVector(side, u * r * 0.8).add(new THREE.Vector3(0, (Math.random() - 0.3) * fx.height, 0));
        p.vel.copy(toward).multiplyScalar(fx.speed * (0.8 + Math.random() * 0.4)).add(new THREE.Vector3(0, fx.rise * Math.random(), 0));
      } else {
        // Implode: particles start around the target and are pulled into it.
        tmp.set(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1).normalize();
        p.pos.copy(at).addScaledVector(tmp, r);
        p.vel.copy(tmp).multiplyScalar(-fx.speed);
      }
    }
    if (fx.ring) {
      this.ring.position.copy(ground).add(new THREE.Vector3(0, 0.06, 0));
      this.ringColor.value.set(stage.typeColors[type] ?? '#ffffff');
      this.ringT = 0;
      this.ringMax = fx.ring * strength;
      this.ring.visible = true;
    }
  }

  /** A ring spreading on the water round a wading apprentice (the shockwave ring, in white). */
  ripple(at, radius, hex) {
    if (this.ringT >= 0 && this.ringT < stage.ring3d.time * 0.6) return;   // a battle ring is still running
    this.ring.position.copy(at);
    this.ringColor.value.set(hex);
    this.ringT = 0;
    this.ringMax = radius;
    this.ring.visible = true;
  }

  flashAt(at, hex, scale = 1) {
    this.flash.position.copy(at);
    this.flashScale = scale;
    this.flashColor.value.set(hex);
    this.flashT = 0;
    this.flash.visible = true;
  }

  shieldAt(at, axis, strength) {
    this.shield.position.copy(at).addScaledVector(axis, 0.22);
    this.shieldT = 0;
    this.shieldStrength = strength;
    this.shield.visible = true;
    this.burst(this.shield.position, 'bond', Math.round(P.counts.shield * strength));
  }

  /** The card leaves the apprentice's hand and arrives exactly when the seal ring closes. */
  throwCard(from, to, seconds, yaw) {
    this.card.visible = true;
    this.card.scale.setScalar(1);
    this.cardYaw = yaw;
    this.cardGlow.value = 0.3;
    this.cardState = { mode: 'fly', from: from.clone(), to: to.clone(), t: 0, dur: seconds };
  }

  glowCard(level) { this.cardGlow.value = stage.card.glow * level; }

  shakeCard() {
    if (!this.cardState) return;
    this.cardState.mode = 'shake';
    this.cardState.t = 0;
  }

  sealCard() {
    if (!this.cardState) return;
    this.cardState.mode = 'seal';
    this.cardState.t = 0;
    this.glowCard(1.5);
    this.burst(this.card.position, 'seal', P.counts.seal);
  }

  breakCard() {
    if (this.card.visible) this.burst(this.card.position, 'seal', P.counts.break);
    this.card.visible = false;
    this.cardState = null;
  }

  /** `sdt` freezes with hit-stop (particles); `dt` does not (the card's flight must land on time). */
  update(sdt, dt) {
    for (let i = 0; i < this.parts.length; i += 1) {
      const p = this.parts[i];
      if (!p.alive) continue;
      p.age += sdt;
      if (p.age < 0) { this.mesh.setMatrixAt(i, HIDDEN); continue; }
      if (p.age >= p.life) {
        p.alive = false;
        this.mesh.setMatrixAt(i, HIDDEN);
        continue;
      }
      p.vel.y -= p.gravity * sdt;
      p.vel.multiplyScalar(Math.exp(-p.drag * sdt));
      if (p.target) p.vel.addScaledVector(tmp.subVectors(p.target, p.pos), sdt * 6);
      p.pos.addScaledVector(p.vel, sdt);
      const k = p.age / p.life;
      q.setFromEuler(e.set(p.age * p.spin, p.age * p.spin * 0.7, 0));
      m4.compose(p.pos, q, s3.setScalar(p.size * (1 - k * k)));
      this.mesh.setMatrixAt(i, m4);
      this.mesh.setColorAt(i, p.color);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;

    if (this.flashT >= 0) {
      this.flashT += sdt;
      const k = Math.min(1, this.flashT / stage.flash.time);
      this.flash.scale.setScalar(stage.flash.size * (this.flashScale ?? 1) * (0.4 + k));
      this.flashLevel.value = stage.flash.intensity * (1 - k) ** 2;
      if (k >= 1) { this.flashT = -1; this.flash.visible = false; }
    }
    if (this.ringT >= 0) {
      this.ringT += sdt;
      const k = Math.min(1, this.ringT / stage.ring3d.time);
      this.ring.scale.setScalar(0.2 + this.ringMax * (1 - (1 - k) ** 3));
      this.ringLevel.value = stage.ring3d.intensity * (1 - k);
      if (k >= 1) { this.ringT = -1; this.ring.visible = false; }
    }
    if (this.shieldT >= 0) {
      this.shieldT += dt;
      const k = Math.min(1, this.shieldT / stage.shield.time);
      this.shield.scale.setScalar(stage.shield.radius * (0.8 + 0.3 * k));
      this.shieldLevel.value = stage.shield.intensity * this.shieldStrength * (1 - k);
      if (k >= 1) { this.shieldT = -1; this.shield.visible = false; }
    }

    const cs = this.cardState;
    if (!cs) return;
    const C = stage.card;
    cs.t += dt;
    if (cs.mode === 'fly') {
      const k = Math.min(1, cs.t / cs.dur);
      this.card.position.lerpVectors(cs.from, cs.to, k);
      this.card.position.y += Math.sin(k * Math.PI) * C.arc;
      this.card.rotation.set((-Math.PI / 2) * (1 - k), this.cardYaw + cs.t * C.spin * (1 - k), 0);
      if (k >= 1) { cs.mode = 'hold'; cs.t = 0; }
    } else if (cs.mode === 'hold' || cs.mode === 'shake') {
      this.card.position.copy(cs.to);
      this.card.position.y += Math.sin(cs.t * 2.2) * 0.02;
      const wobble = cs.mode === 'shake' ? Math.sin(cs.t * 26) * Math.exp(-cs.t * 5) * C.shakeAngle : 0;
      this.card.rotation.set(0, this.cardYaw, wobble);
    } else if (cs.mode === 'seal') {
      const k = Math.min(1, cs.t / 0.6);
      this.card.scale.setScalar(Math.max(0.001, (1 + Math.sin(k * Math.PI) * 0.6) * (1 - k * k)));
      this.card.rotation.y += dt * 14 * k;
      if (k >= 1) { this.card.visible = false; this.cardState = null; }
    }
    this.cardGlow.value = Math.max(0.3, this.cardGlow.value * Math.exp(-dt * 1.2));
  }

  /** Puts every effect in view for one frame so its shaders compile at boot, not mid-fight. */
  warmAt(at) {
    this.burst(at, 'neutral', 4);
    this.update(0.001, 0.001);
    this.flash.position.copy(at);
    this.flash.scale.setScalar(0.1);
    this.flash.visible = true;
    this.shield.position.copy(at);
    this.shield.scale.setScalar(0.1);
    this.shield.visible = true;
    this.card.position.copy(at);
    this.card.visible = true;
    this.ring.position.copy(at);
    this.ring.scale.setScalar(0.1);
    this.ring.visible = true;
  }

  clear() {
    for (let i = 0; i < this.parts.length; i += 1) {
      this.parts[i].alive = false;
      this.mesh.setMatrixAt(i, HIDDEN);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.flash.visible = false;
    this.shield.visible = false;
    this.card.visible = false;
    this.ring.visible = false;
    this.ringT = -1;
    this.flashT = -1;
    this.shieldT = -1;
    this.cardState = null;
  }
}
