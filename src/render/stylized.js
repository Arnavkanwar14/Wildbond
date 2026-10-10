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
// Brush: a low-frequency warped Worley pattern on bind-pose position, multiplied into albedo, so
// surfaces carry painted strokes that stay put on an animated body. The pattern is baked once
// into a tileable texture and sampled triplanar (3 reads): evaluating a 3D Worley per pixel
// (27 cells) cost ~4 ms on the terrain and ~3.5 ms on forest canopies (measured 2026-09-19).
import * as THREE from 'three/webgpu';
import {
  uniform, float, vec3, smoothstep, normalView, diffuseColor, positionGeometry, positionLocal, normalLocal,
  vertexColor, mx_worley_noise_float, mx_noise_float, vec4, color, texture, pow, abs, normalGeometry,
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

// The baked brush: `cells` Worley cells per tile side, each point jittered, the lookup domain
// warped by a tileable sum of sines (the per-pixel version warped by mx_noise). Values are the
// F1 distance, as mx_worley_noise_float returns.
const BRUSH = cfg.brushTexture;
let brushTex = null;
const cellTex = new Map();
function bakeBrush(warpAmount = BRUSH.warp) {
  const n = BRUSH.size;
  const T = BRUSH.cells;
  const rand = (i, j, k) => {
    const s = Math.sin(((i % T + T) % T) * 127.1 + ((j % T + T) % T) * 311.7 + k * 74.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const warp = (u, v) => {
    const w = (a, b, ph) => Math.sin((2 * Math.PI / T) * (a * u + b * v) + ph);
    return [
      (w(1, 2, 0.3) + w(3, -1, 1.7) * 0.5 + w(-2, 3, 4.1) * 0.25) / 1.75,
      (w(2, -1, 2.2) + w(-1, 3, 0.9) * 0.5 + w(3, 2, 5.3) * 0.25) / 1.75,
    ];
  };
  const data = new Uint8Array(n * n);
  for (let y = 0; y < n; y += 1) {
    for (let x = 0; x < n; x += 1) {
      const u = (x / n) * T;
      const v = (y / n) * T;
      const [wx, wy] = warp(u, v);
      const qx = u + wx * warpAmount;
      const qy = v + wy * warpAmount;
      const cx = Math.floor(qx);
      const cy = Math.floor(qy);
      let best = 9;
      for (let j = -1; j <= 1; j += 1) {
        for (let i = -1; i <= 1; i += 1) {
          const px = cx + i + rand(cx + i, cy + j, 0);
          const py = cy + j + rand(cx + i, cy + j, 1);
          best = Math.min(best, Math.hypot(px - qx, py - qy));
        }
      }
      data[y * n + x] = Math.round(Math.min(1, best) * 255);
    }
  }
  const tex = new THREE.DataTexture(data, n, n, THREE.RedFormat, THREE.UnsignedByteType);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * A painted-stroke multiplier near 1, from bind-pose (or any) position. `normal` must be in the
 * same space as `position`; it picks the triplanar projection so walls do not streak.
 */
export function brush(position, which, normal = normalLocal) {
  if (!brushTex) brushTex = bakeBrush();
  const b = cfg.brush[which];
  const p = position.mul(b.scale / BRUSH.cells);
  const w = pow(abs(normal), vec3(4));
  const wn = w.div(w.x.add(w.y).add(w.z));
  const cells = texture(brushTex, p.yz).r.mul(wn.x)
    .add(texture(brushTex, p.xz).r.mul(wn.y))
    .add(texture(brushTex, p.xy).r.mul(wn.z));
  return float(1 - b.amount / 2).add(cells.mul(b.amount));
}

/**
 * A raw cell field (0 at a cell's heart, 1 at its edges) sampled flat on the ground. `warp` 0
 * gives round cells - cobbles; the painterly default warp makes them squirm.
 */
export function brushCells(xz, scale, warp = 0) {
  if (!cellTex.has(warp)) cellTex.set(warp, bakeBrush(warp));
  return texture(cellTex.get(warp), xz.mul(scale / BRUSH.cells)).r;
}

export const bindPosition = positionGeometry;
export const bindNormal = normalGeometry;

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
