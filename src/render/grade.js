// Colour grade: lift / gamma / gain, saturation, a split-tone by luma and a vignette. One set of
// values per zone (data/grade.json), cross-faded as the player moves, so each zone has its own
// palette without any per-zone shader. Applied in linear HDR, before tone mapping.
import * as THREE from 'three/webgpu';
import { uniform, vec3, vec4, float, dot, mix, pow, max, smoothstep, screenUV, length } from 'three/tsl';
import cfg from '../../data/grade.json';

const LUMA = vec3(0.2126, 0.7152, 0.0722);

export function createGrade() {
  const u = {
    lift: uniform(new THREE.Vector3()),
    gamma: uniform(new THREE.Vector3(1, 1, 1)),
    gain: uniform(new THREE.Vector3(1, 1, 1)),
    saturation: uniform(1),
    shadowTint: uniform(new THREE.Color('#ffffff')),
    highlightTint: uniform(new THREE.Color('#ffffff')),
    tintAmount: uniform(0),
    vignette: uniform(0),
  };
  const target = {};
  const setOf = (id) => ({ ...cfg.default, ...(cfg.zones[id] || {}) });
  let current = setOf(null);
  Object.assign(target, current);

  const apply = (color) => {
    let c = max(color.rgb.mul(u.gain).add(u.lift), 0).pow(vec3(1).div(u.gamma));
    const luma = dot(c, LUMA);
    c = mix(vec3(luma), c, u.saturation);
    const t = smoothstep(0.12, 0.85, luma.div(luma.add(1)));
    const tint = mix(vec3(u.shadowTint), vec3(u.highlightTint), t);
    c = mix(c, c.mul(tint).mul(1.12), u.tintAmount);
    const d = length(screenUV.sub(0.5));
    c = c.mul(float(1).sub(u.vignette.mul(smoothstep(0.38, 0.86, d))));
    return vec4(c, color.a);
  };

  const lerp3 = (v, [x, y, z], k) => { v.x += (x - v.x) * k; v.y += (y - v.y) * k; v.z += (z - v.z) * k; };
  const lerpC = (c, hex, k) => c.lerp(new THREE.Color(hex), k);

  return {
    apply,
    uniforms: u,
    /** Moves the grade toward `zoneId`'s values; call once per rendered frame. */
    /** `saturation` scales the zone's target (grey weather drains colour). */
    update(dt, zoneId, saturation = 1) {
      const want = setOf(zoneId);
      const k = Math.min(1, dt / cfg.blendSeconds);
      lerp3(u.lift.value, want.lift, k);
      lerp3(u.gamma.value, want.gamma, k);
      lerp3(u.gain.value, want.gain, k);
      u.saturation.value += (want.saturation * saturation - u.saturation.value) * k;
      u.tintAmount.value += (want.tintAmount - u.tintAmount.value) * k;
      u.vignette.value += (want.vignette - u.vignette.value) * k;
      lerpC(u.shadowTint.value, want.shadowTint, k);
      lerpC(u.highlightTint.value, want.highlightTint, k);
      current = want;
    },
    /** Jumps straight to a zone's values (boot, teleports). */
    snap(zoneId) { this.update(cfg.blendSeconds * 10, zoneId); },
  };
}
