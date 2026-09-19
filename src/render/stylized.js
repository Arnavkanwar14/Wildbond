// One stylized surface for the whole game (docs/HANDOFF-PLAN.md, Phase B).
//
// Lighting: three's physical model computes direct light as dot(N, L) x lightColor. stylize()
// swaps that smooth fall-off for a two-step ramp with a soft feather, by rescaling lightColor
// before the physical model sees it - so specular, sheen, clearcoat and shadows all stay, and
// only the terminator changes: lit, a mid tone, and shade. The shade side gets a cool fill
// tinted by the sky, which is what makes a stylized image read warm-in-light, cool-in-shadow.
//
// Every value is a shared uniform, so styling never adds a shader per object.
//
// Outlines: an inverted hull around characters only (creatures and the apprentice). The hull
// is a second SkinnedMesh on the same geometry and skeleton, pushed out along the skinned normal
// and drawn back-faces-only in a darkened body colour, so characters read as drawn and the
// world reads as painted.
//
// Brush: a low-frequency Worley pattern on bind-pose position, multiplied into albedo, so
// surfaces carry painted strokes that stay put on an animated body.
import * as THREE from 'three/webgpu';
import {
  uniform, float, vec3, smoothstep, normalView, diffuseColor, positionGeometry, positionLocal, normalLocal,
  vertexColor, mx_worley_noise_float, mx_noise_float, vec4, color,
} from 'three/tsl';
import cfg from '../../data/style.json';

export const style = {
  lo: uniform(cfg.ramp.lo),
  hi: uniform(cfg.ramp.hi),
  feather: uniform(cfg.ramp.feather),
  mid: uniform(cfg.ramp.mid),
  coolTint: uniform(new THREE.Color(cfg.cool.tint)),
  coolAmount: uniform(cfg.cool.amount),
  // World direction toward the sun, kept current by the sky; foliage uses it for back-light.
  sunDir: uniform(new THREE.Vector3(0, 1, 0)),
};

/** Lit 1, mid-tone `mid`, shade 0, with soft steps at `lo` and `hi` on dot(N, L). */
function ramp(ndl) {
  const f = style.feather;
  const a = smoothstep(style.lo.sub(f), style.lo.add(f), ndl);
  const b = smoothstep(style.hi.sub(f), style.hi.add(f), ndl);
  return a.mul(style.mid).add(b.mul(float(1).sub(style.mid)));
}

const INV_PI = 1 / Math.PI;

/** Gives a node material the stylized light ramp. Returns the material. */
export function stylize(material) {
  const setup = material.setupLightingModel.bind(material);
  material.setupLightingModel = (builder) => {
    const model = setup(builder);
    const direct = model.direct.bind(model);
    model.direct = (data, b) => {
      const ndlRaw = normalView.dot(data.lightDirection);
      const ndl = ndlRaw.clamp();
      const band = ramp(ndlRaw);
      // Rescale so the physical model's dot(N, L) x lightColor becomes band x lightColor.
      direct({ ...data, lightColor: data.lightColor.mul(band.div(ndl.max(cfg.ramp.minDot))) }, b);
      const fill = data.lightColor.mul(style.coolTint).mul(float(1).sub(band)).mul(style.coolAmount);
      data.reflectedLight.directDiffuse.addAssign(fill.mul(diffuseColor.rgb).mul(INV_PI));
    };
    return model;
  };
  const key = material.customProgramCacheKey.bind(material);
  material.customProgramCacheKey = () => `${key()}|stylized`;
  return material;
}

/** A painted-stroke multiplier near 1, from bind-pose (or any) position. */
export function brush(position, which) {
  const b = cfg.brush[which];
  const p = position.mul(b.scale);
  const cells = mx_worley_noise_float(p.add(mx_noise_float(p.mul(0.5)).mul(b.warp)));
  return float(1 - b.amount / 2).add(cells.mul(b.amount));
}

export const bindPosition = positionGeometry;

// --- outlines --------------------------------------------------------------------------------

const outlineWidth = { creature: uniform(cfg.outline.creature), apprentice: uniform(cfg.outline.apprentice) };

function outlineMaterial(kind) {
  const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide });
  mat.positionNode = positionLocal.add(normalLocal.mul(outlineWidth[kind]));
  mat.colorNode = kind === 'creature'
    ? vec4(vertexColor().rgb.mul(cfg.outline.darken), 1)
    : vec4(vec3(color(cfg.outline.color)), 1);
  return mat;
}

let outlineMats = null;

/**
 * Adds a hull outline to each named skinned mesh of a character. Creatures take their outline
 * colour from their vertex colours; the apprentice uses one dark ink colour.
 */
export function addOutlines(group, meshes, kind) {
  outlineMats ??= { creature: outlineMaterial('creature'), apprentice: outlineMaterial('apprentice') };
  for (const mesh of meshes) {
    if (!mesh || !mesh.isSkinnedMesh) continue;
    const hull = new THREE.SkinnedMesh(mesh.geometry, outlineMats[kind]);
    hull.bind(mesh.skeleton, mesh.bindMatrix);
    hull.castShadow = false;
    hull.receiveShadow = false;
    hull.frustumCulled = false;
    hull.userData.outline = true;
    group.add(hull);
  }
}
