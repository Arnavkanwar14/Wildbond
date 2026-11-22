// The live fight's ground telegraphs: every zone (src/battle/live/zones.js) drawn on the terrain.
// Each zone is an OUTLINE ribbon plus a PROGRESS ribbon (a circle closing on its edge, a strip filling
// from the foe along its lane, a cone sweeping out from its apex), so the shape says where and the
// progress says when.
//
// No new shader: every ribbon uses the same node graph as the battle shockwave ring in vfx.js (a band
// across the uv radius, additive), with its own uniforms. Pipelines are cached by shader text, so
// the ring's program, warmed at boot, draws every shape. Ribbons are built in world space with the
// terrain height under every vertex, so a long charge lane never cuts into a slope.
import * as THREE from 'three/webgpu';
import { uniform, uv, length, smoothstep, float, vec4 } from 'three/tsl';
import live from '../../data/live.json';

const F = live.fx;

/** The vfx.js shockwave ring's material, rebuilt with its own uniforms (same shader text). */
function ringMaterial() {
  const tint = uniform(new THREE.Color(1, 1, 1));
  const level = uniform(0);
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  const rr = length(uv().sub(0.5)).mul(2);
  const band = smoothstep(0.62, 0.86, rr).mul(float(1).sub(smoothstep(0.86, 1.0, rr)));
  m.colorNode = vec4(tint.mul(band).mul(level), 1);
  return { m, tint, level };
}

/** A ribbon along a polyline of [x, z] points: inner edge at uv radius 0.31, outer at 0.5 (the band). */
class Ribbon {
  constructor(group, max) {
    this.max = max;
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(max * 2 * 3);
    const nrm = new Float32Array(max * 2 * 3);
    for (let i = 0; i < max * 2; i += 1) nrm[i * 3 + 1] = 1;
    const uvs = new Float32Array(max * 2 * 2);
    for (let i = 0; i < max; i += 1) {
      uvs.set([0.5 + 0.31, 0.5], i * 4);
      uvs.set([0.5 + 0.5, 0.5], i * 4 + 2);
    }
    const idx = [];
    for (let i = 0; i < max - 1; i += 1) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    g.setIndex(idx);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    this.geo = g;
    this.mat = ringMaterial();
    this.mesh = new THREE.Mesh(g, this.mat.m);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 2;
    group.add(this.mesh);
  }

  /** points: [[x, z], ...]; closed joins the last to the first; width in m; height(x, z) samples the ground. */
  set(points, closed, width, height, lift) {
    const pts = closed ? [...points, points[0]] : points;
    const n = Math.min(pts.length, this.max);
    for (let i = 0; i < n; i += 1) {
      const p = pts[i], a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
      let tx = b[0] - a[0], tz = b[1] - a[1];
      const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
      // Outer edge pushed out along the side normal, inner edge pulled in: the band reads as a line.
      const nx = tz, nz = -tx;
      const ix = p[0] - nx * width * 0.5, iz = p[1] - nz * width * 0.5;
      const ox = p[0] + nx * width * 0.5, oz = p[1] + nz * width * 0.5;
      this.pos.set([ix, height(ix, iz) + lift, iz, ox, height(ox, oz) + lift, oz], i * 6);
    }
    // Unused tail collapses onto the last point (zero-area triangles).
    for (let i = n; i < this.max; i += 1) this.pos.copyWithin(i * 6, (n - 1) * 6, n * 6);
    this.geo.attributes.position.needsUpdate = true;
    this.mesh.visible = n > 1;
  }

  hide() { this.mesh.visible = false; }
}

const arc = (cx, cz, r, from, to, steps) => Array.from({ length: steps + 1 }, (_, i) => { const a = from + ((to - from) * i) / steps; return [cx + Math.sin(a) * r, cz + Math.cos(a) * r]; });

/** The outline and the progress line of one zone at progress k (0 = just thrown, 1 = landing). */
function shapes(z, k) {
  const S = F.segments;
  if (z.shape === 'circle' || z.shape === 'bolt') {
    const r = Math.max(0.05, z.r);
    return { outline: [arc(z.x, z.z, r, 0, Math.PI * 2, S).slice(0, -1), true], progress: [arc(z.x, z.z, r * (1 + (live.ringStart - 1) * (1 - k)), 0, Math.PI * 2, S).slice(0, -1), true] };
  }
  if (z.shape === 'cone') {
    const half = z.angle / 2;
    const edge = arc(z.x, z.z, z.r, z.dir - half, z.dir + half, Math.max(4, Math.round((S * z.angle) / (Math.PI * 2))));
    return { outline: [[[z.x, z.z], ...edge], true], progress: [arc(z.x, z.z, Math.max(0.1, z.r * k), z.dir - half, z.dir + half, Math.max(4, Math.round((S * z.angle) / (Math.PI * 2)))), false] };
  }
  // strip: the lane's rectangle, and a bar across it that runs from the foe to the far end.
  const ux = Math.sin(z.dir), uz = Math.cos(z.dir), sx = uz * z.width * 0.5, sz = -ux * z.width * 0.5;
  const at = (d) => [z.x + ux * d, z.z + uz * d];
  const a = at(0), b = at(z.length);
  const L = Math.max(0.1, z.length * k);
  const c = at(L);
  return {
    outline: [[[a[0] - sx, a[1] - sz], [b[0] - sx, b[1] - sz], [b[0] + sx, b[1] + sz], [a[0] + sx, a[1] + sz]], true],
    progress: [[[c[0] - sx, c[1] - sz], [c[0] + sx, c[1] + sz]], false],
  };
}

export class ZoneFx {
  constructor(scene, field) {
    this.field = field;
    this.group = new THREE.Group();
    this.group.name = 'live-zones';
    scene.add(this.group);
    this.pool = Array.from({ length: F.pool }, () => ({ outline: new Ribbon(this.group, F.segments + 2), progress: new Ribbon(this.group, F.segments + 2) }));
  }

  /**
   * Draws the fight's zones (F.view().zones). colour(z) gives the hex for a zone; parry window
   * test and levels come from live.json.
   */
  update(zones, colour) {
    const h = (x, z) => this.field.heightAt(x, z);
    let i = 0;
    for (const z of zones) {
      if (i >= this.pool.length) break;
      const slot = this.pool[i++];
      const k = Math.min(1, Math.max(0, 1 - z.left / Math.max(1e-3, z.of)));
      const s = shapes(z, k);
      const hex = colour(z);
      const lvl = z.owner === 'foe' ? (z.locked ? live.ringLevel : live.ringLevel * live.trackingLevel) : live.ringLevel * F.allyLevel;
      slot.outline.set(s.outline[0], s.outline[1], F.width, h, live.anim.ringLift);
      slot.outline.mat.tint.value.set(hex);
      slot.outline.mat.level.value = lvl * F.outlineShare;
      slot.progress.set(s.progress[0], s.progress[1], F.width * F.progressWidth, h, live.anim.ringLift + F.progressLift);
      slot.progress.mat.tint.value.set(hex);
      slot.progress.mat.level.value = lvl;
    }
    for (; i < this.pool.length; i += 1) { this.pool[i].outline.hide(); this.pool[i].progress.hide(); }
  }

  hide() { for (const p of this.pool) { p.outline.hide(); p.progress.hide(); } }

  /** Shows every ribbon once under the loading screen, so their first real frame compiles nothing. */
  warm(at) {
    const h = (x, z) => this.field.heightAt(x, z);
    this.pool.forEach((p, n) => {
      const pts = arc(at.x + n * 0.1, at.z, 1, 0, Math.PI * 2, F.segments).slice(0, -1);
      p.outline.set(pts, true, F.width, h, live.anim.ringLift); p.outline.mat.level.value = 0.001;
      p.progress.set(pts, true, F.width, h, live.anim.ringLift); p.progress.mat.level.value = 0.001;
    });
  }
}
