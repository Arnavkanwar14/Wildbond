// The live fight's ground telegraphs: every zone (src/battle/live/zones.js) painted on the terrain so
// a glance answers five questions:
//   where      the shape's edge line (circle, cone, lane, bolt with chevrons along its heading);
//   when       a fill that grows from the origin (centre / apex / the foe's end of a lane) and reaches
//              the edge at impact, led by a bright front line - each zone of a pattern on its own clock;
//   parry?     a parryable foe zone has a solid edge in the parry colours (gold in the window); one that
//              must be stepped out of has its own red, a dashed edge marching round it and teeth;
//   locked     before the lock the edge is thin and dim; at the lock a second outline rushes in onto
//              the edge and the zone flashes, then the edge stays wide and bright;
//   Surge      an outer rim in a hot colour and a wider, brighter edge.
//
// No new shader: every mesh uses the vfx.js shockwave ring's node graph (brightness = a band over the
// uv radius) with its own uniforms, so the ring's program, warmed at boot, draws everything. Each
// vertex's uv radius is chosen to give the brightness wanted there (rrOf), so fills, gradients,
// dashes and pulses are geometry. Vertices sit on the terrain (heightAt), so lanes never cut slopes.
// All tuning: data/live-fx.json.
import * as THREE from 'three/webgpu';
import { uniform, uv, length, smoothstep, float, vec4 } from 'three/tsl';
import live from '../../data/live.json';
import FX from '../../data/live-fx.json';
import { centre } from './live/zones.js';

// The ring shader's band (must match vfx.js and ringMaterial below): 0 at uv radius RR0, 1 at RR1.
const RR0 = 0.62;
const RR1 = 0.86;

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

/** The uv radius where the band gives brightness b (0-1): the inverse of smoothstep over RR0..RR1. */
const rrOf = (b) => { const y = Math.min(1, Math.max(0, b)); return RR0 + (RR1 - RR0) * (0.5 - Math.sin(Math.asin(1 - 2 * y) / 3)); };

// Scratch grids (positions xyz, uv radius) shared by every build: rows x cols vertices.
const GP = new Float32Array(8192 * 3);
const GR = new Float32Array(8192);

/** A mesh of independent quads rebuilt every frame; only the used range is drawn and uploaded. */
class Soup {
  constructor(group, quads) {
    this.max = quads;
    this.n = 0;
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(quads * 12);
    this.uvs = new Float32Array(quads * 8).fill(0.5);
    const nrm = new Float32Array(quads * 12);
    for (let i = 1; i < nrm.length; i += 3) nrm[i] = 1;
    const idx = new Uint16Array(quads * 6);
    for (let q = 0; q < quads; q += 1) { const a = q * 4; idx.set([a, a + 1, a + 2, a, a + 2, a + 3], q * 6); }
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    this.pa = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.ua = new THREE.BufferAttribute(this.uvs, 2).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.pa);
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    g.setAttribute('uv', this.ua);
    g.setDrawRange(0, 0);
    this.geo = g;
    this.mat = ringMaterial();
    this.mesh = new THREE.Mesh(g, this.mat.m);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 2;
    group.add(this.mesh);
  }

  begin() { this.n = 0; }

  /** Quads over a rows x cols grid held in GP/GR (row-major); cells whose four corners are dark are skipped. */
  grid(rows, cols) {
    for (let i = 0; i < rows - 1; i += 1) {
      for (let j = 0; j < cols - 1; j += 1) {
        if (this.n >= this.max) return;
        const c0 = i * cols + j, c1 = c0 + 1, c2 = c0 + cols + 1, c3 = c0 + cols;
        if (GR[c0] <= RR0 && GR[c1] <= RR0 && GR[c2] <= RR0 && GR[c3] <= RR0) continue;
        const o = this.n * 12, u = this.n * 8;
        for (let k = 0; k < 4; k += 1) {
          const c = k === 0 ? c0 : k === 1 ? c1 : k === 2 ? c2 : c3;
          this.pos[o + k * 3] = GP[c * 3]; this.pos[o + k * 3 + 1] = GP[c * 3 + 1]; this.pos[o + k * 3 + 2] = GP[c * 3 + 2];
          this.uvs[u + k * 2] = 0.5 + GR[c] / 2;
        }
        this.n += 1;
      }
    }
  }

  end() {
    this.geo.setDrawRange(0, this.n * 6);
    this.pa.clearUpdateRanges(); this.pa.addUpdateRange(0, Math.max(1, this.n * 12)); this.pa.needsUpdate = true;
    this.ua.clearUpdateRanges(); this.ua.addUpdateRange(0, Math.max(1, this.n * 8)); this.ua.needsUpdate = true;
    this.mesh.visible = this.n > 0;
  }

  hide() { this.mesh.visible = false; }
}

const arc = (cx, cz, r, from, to, steps) => Array.from({ length: steps + 1 }, (_, i) => { const a = from + ((to - from) * i) / steps; return [cx + Math.sin(a) * r, cz + Math.cos(a) * r]; });

/** Sorted sample positions over 0..L: even rows (FX.grid) plus the given feature positions. */
function samples(L, feats) {
  const n = Math.min(FX.grid.maxRows, Math.max(1, Math.ceil(L / FX.grid.step)));
  const out = Array.from({ length: n + 1 }, (_, i) => (L * i) / n);
  for (const f of feats) if (f > 0 && f < L) out.push(f);
  out.sort((a, b) => a - b);
  return out.filter((v, i) => i === 0 || v - out[i - 1] > 1e-3);
}

/**
 * A path with outward normals (paths run so that (-tz, tx) points out of the shape) and miter scales.
 * Returns { pts, nrm, sc, cum, len } with the closing point repeated for closed paths.
 */
function prep(points, closed) {
  const pts = closed ? [...points, points[0]] : points.slice();
  const n = pts.length;
  const seg = [];
  for (let i = 0; i < n - 1; i += 1) {
    const tx = pts[i + 1][0] - pts[i][0], tz = pts[i + 1][1] - pts[i][1], l = Math.hypot(tx, tz) || 1e-6;
    seg.push([-tz / l, tx / l, l]);
  }
  const nrm = [], sc = [], cum = [0];
  for (let i = 0; i < n; i += 1) {
    let a = seg[i - 1], b = seg[i];
    if (closed && i === 0) a = seg[n - 2];
    if (closed && i === n - 1) b = seg[0];
    a = a ?? b; b = b ?? a;
    let nx = a[0] + b[0], nz = a[1] + b[1];
    const nl = Math.hypot(nx, nz);
    if (nl < 1e-4) { nx = b[0]; nz = b[1]; } else { nx /= nl; nz /= nl; }
    nrm.push([nx, nz]);
    sc.push(1 / Math.max(1 / FX.outline.miterMax, nx * a[0] + nz * a[1]));
    if (i > 0) cum.push(cum[i - 1] + seg[i - 1][2]);
  }
  return { pts, nrm, sc, cum, len: cum[n - 1] };
}

/** The point, normal and miter scale at arc length s along a prepared path. */
function at(P, s) {
  const n = P.pts.length;
  let i = 0;
  while (i < n - 2 && P.cum[i + 1] < s) i += 1;
  const l = P.cum[i + 1] - P.cum[i] || 1e-6, t = Math.min(1, Math.max(0, (s - P.cum[i]) / l));
  const a = P.pts[i], b = P.pts[i + 1], na = P.nrm[i], nb = P.nrm[i + 1];
  let nx = na[0] + (nb[0] - na[0]) * t, nz = na[1] + (nb[1] - na[1]) * t;
  const nl = Math.hypot(nx, nz) || 1; nx /= nl; nz /= nl;
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, nx, nz, P.sc[i] + (P.sc[i + 1] - P.sc[i]) * t];
}

export class ZoneFx {
  constructor(scene, field) {
    this.field = field;
    this.group = new THREE.Group();
    this.group.name = 'live-zones';
    scene.add(this.group);
    this.pool = Array.from({ length: FX.pool }, () => ({ body: new Soup(this.group, FX.quads.body), accent: new Soup(this.group, FX.quads.accent) }));
    this.seen = new Map();   // zone id -> { lockLeft }: when its lock was first seen (pool slots shift)
    this.window = live.parry.resonant[0];
  }

  /** Lays a band along samples [x, z, nx, nz, scale] with a profile [[offset in units of w, brightness]]. */
  band(soup, rows, profile, w, gain, shift = 0) {
    const cols = profile.length;
    rows.forEach((r, i) => {
      for (let j = 0; j < cols; j += 1) {
        const off = (profile[j][0] * w + shift) * r[4];
        const x = r[0] + r[2] * off, z = r[1] + r[3] * off, k = (i * cols + j);
        GP[k * 3] = x; GP[k * 3 + 1] = this.field.heightAt(x, z) + this.lift; GP[k * 3 + 2] = z;
        GR[k] = rrOf(profile[j][1] * gain);
      }
    });
    soup.grid(rows.length, cols);
  }

  /** A whole (closed or open) path as one band. */
  line(soup, P, profile, w, gain, shift = 0) {
    this.band(soup, P.pts.map((p, i) => [p[0], p[1], P.nrm[i][0], P.nrm[i][1], P.sc[i]]), profile, w, gain, shift);
  }

  /** The path as dashes marching by `crawl` m, with a tooth pointing in at each dash's middle. */
  dashes(soup, P, profile, w, gain, crawl) {
    const U = FX.unparryable;
    const period0 = U.dash + U.gap;
    const count = Math.max(1, Math.round(P.len / period0));
    const period = P.len / count, on = (period * U.dash) / period0;
    const off = ((crawl % period) + period) % period;
    for (let d = -1; d < count; d += 1) {
      const s0 = Math.max(0, off + d * period), s1 = Math.min(P.len, off + d * period + on);
      if (s1 - s0 < 0.02) continue;
      const rows = [at(P, s0)];
      for (let i = 1; i < P.pts.length - 1; i += 1) if (P.cum[i] > s0 && P.cum[i] < s1) rows.push([P.pts[i][0], P.pts[i][1], P.nrm[i][0], P.nrm[i][1], P.sc[i]]);
      rows.push(at(P, s1));
      this.band(soup, rows, profile, w, gain);
      // The tooth: a short bar from the edge inward, across the dash's middle.
      const m = at(P, (s0 + s1) / 2), tl = U.tooth.length;
      this.band(soup, [[m[0], m[1], m[3], -m[2], 1], [m[0] - m[2] * tl, m[1] - m[3] * tl, m[3], -m[2], 1]], U.tooth.profile, U.tooth.width, gain);
    }
  }

  /**
   * The fill: a polar grid (circle, cone) or a lane grid (strip), brightness by progress k. A circle
   * fills only outside r0 (the radius of a smaller zone on the same centre, drawn by that zone), so a
   * ripple of nested rings reads as waves running outward, each on its own clock.
   */
  fill(soup, z, k, gain, r0 = 0) {
    const Fl = FX.fill;
    const bOf = (d, L) => {
      const front = k * L;
      let b = d <= front ? Fl.filledFrom + (Fl.filledTo - Fl.filledFrom) * k : Fl.base;
      if (k > 0.01) b += Fl.front * Math.max(0, 1 - Math.abs(d - front) / Fl.frontWidth);
      return b * gain;
    };
    if (z.shape === 'strip') {
      const L = z.length, W = z.width;
      if (L < 0.05) return;
      const ux = Math.sin(z.dir), uz = Math.cos(z.dir), front = k * L;
      const rows = samples(L, [front - Fl.frontWidth, front - 1e-3, front, front + Fl.frontWidth]);
      const cols = FX.grid.stripCols;
      rows.forEach((d, i) => {
        const b = rrOf(bOf(d, L));
        for (let j = 0; j < cols; j += 1) {
          const s = (j / (cols - 1) - 0.5) * W, x = z.x + ux * d + uz * s, y = z.z + uz * d - ux * s, q = i * cols + j;
          GP[q * 3] = x; GP[q * 3 + 1] = this.field.heightAt(x, y) + this.lift; GP[q * 3 + 2] = y; GR[q] = b;
        }
      });
      soup.grid(rows.length, cols);
      return;
    }
    const R = Math.max(0.05, z.r), front = r0 + k * (R - r0);
    const full = z.shape !== 'cone';
    const a0 = full ? 0 : z.dir - z.angle / 2, a1 = full ? Math.PI * 2 : z.dir + z.angle / 2;
    const spokes = full ? FX.grid.spokes : Math.max(FX.grid.minSpokes, Math.round((FX.grid.spokes * z.angle) / (Math.PI * 2)));
    const rows = samples(R - r0, [front - Fl.frontWidth, front - 1e-3, front, front + Fl.frontWidth].map((v) => v - r0)).map((d) => d + r0);
    const cols = spokes + 1;
    rows.forEach((d, i) => {
      const b = rrOf(bOf(d - r0, R - r0));
      for (let j = 0; j < cols; j += 1) {
        const a = a0 + ((a1 - a0) * j) / spokes, x = z.x + Math.sin(a) * d, y = z.z + Math.cos(a) * d, q = i * cols + j;
        GP[q * 3] = x; GP[q * 3 + 1] = this.field.heightAt(x, y) + this.lift; GP[q * 3 + 2] = y; GR[q] = b;
      }
    });
    soup.grid(rows.length, cols);
  }

  /** The zone's outline as [x, z] points (outward normals), scaled by s about `about`. */
  outline(z, s = 1, about = null) {
    const S = FX.grid.spokes;
    let pts;
    if (z.shape === 'cone') {
      const half = z.angle / 2;
      pts = [[z.x, z.z], ...arc(z.x, z.z, z.r, z.dir - half, z.dir + half, Math.max(FX.grid.minSpokes, Math.round((S * z.angle) / (Math.PI * 2))))];
    } else if (z.shape === 'strip') {
      const ux = Math.sin(z.dir), uz = Math.cos(z.dir), sx = uz * z.width * 0.5, sz = -ux * z.width * 0.5;
      const a = [z.x, z.z], b = [z.x + ux * z.length, z.z + uz * z.length];
      pts = [[a[0] - sx, a[1] - sz], [b[0] - sx, b[1] - sz], [b[0] + sx, b[1] + sz], [a[0] + sx, a[1] + sz]];
    } else pts = arc(z.x, z.z, Math.max(0.05, z.r), 0, Math.PI * 2, S).slice(0, -1);
    if (s !== 1 && about) pts = pts.map((p) => [about.x + (p[0] - about.x) * s, about.z + (p[1] - about.z) * s]);
    return prep(pts, true);
  }

  /** Chevrons ahead of a bolt along its heading (and a lane to its aim point when the view gives one). */
  chevrons(soup, z, gain, w) {
    const B = FX.bolt, prof = B.profile;
    const ux = Math.sin(z.dir ?? 0), uz = Math.cos(z.dir ?? 0);
    for (let i = 0; i < B.count; i += 1) {
      const d = z.r + B.gap + i * B.spacing, tx = z.x + ux * d, tz = z.z + uz * d;
      const back = B.size * Math.SQRT1_2;
      const pts = [[tx - ux * back + uz * back, tz - uz * back - ux * back], [tx, tz], [tx - ux * back - uz * back, tz - uz * back + ux * back]];
      this.line(soup, prep(pts, false), prof, w, gain * Math.max(0, 1 - i * B.fade));
    }
    if (z.aimAt) {
      const sx = uz * z.r, sz = -ux * z.r;
      for (const sgn of [-1, 1]) this.line(soup, prep([[z.x + sx * sgn, z.z + sz * sgn], [z.aimAt.x + sx * sgn, z.aimAt.z + sz * sgn]], false), prof, w, gain * B.laneLevel);
    }
  }

  /**
   * Draws the fight's zones (F.view().zones). colour(z) gives the hex for a zone (liveMode.js: your
   * creature's type colour, the parry colours for a foe zone); unparryable foe zones use their own.
   */
  update(zones, colour) {
    this.lift = FX.lift;
    const O = FX.outline, Lv = FX.levels;
    const alive = new Set();
    let i = 0;
    // A circle nested on another's centre fills only outside the inner one (see fill()).
    const inner = (z) => {
      let r0 = 0;
      if (z.shape !== 'circle') return 0;
      for (const o of zones) if (o !== z && o.shape === 'circle' && o.owner === z.owner && o.r < z.r && o.r > r0 && Math.hypot(o.x - z.x, o.z - z.z) < FX.fill.nestedWithin) r0 = o.r;
      return r0;
    };
    for (const z of zones) {
      if (i >= this.pool.length) break;
      const slot = this.pool[i++];
      alive.add(z.id);
      let st = this.seen.get(z.id);
      if (!st) { st = { lockLeft: null }; this.seen.set(z.id, st); }
      if (z.locked && st.lockLeft === null) st.lockLeft = z.left;
      const foe = z.owner === 'foe';
      const hard = foe && !z.parryable;
      const k = Math.min(1, Math.max(0, 1 - z.left / Math.max(1e-3, z.of)));
      const age = st.lockLeft === null ? -1 : st.lockLeft - z.left;
      const pulse = foe && age >= 0 && age < FX.lock.time ? 1 - age / FX.lock.time : 0;

      let lvl = foe ? Lv.foe * (z.locked ? 1 : Lv.tracking) : Lv.ally;
      if (foe && z.parryable && -z.left >= this.window) lvl *= Lv.window;
      if (z.surge) lvl *= Lv.surge;
      const hex = hard ? (z.locked ? FX.unparryable.locked : FX.unparryable.tracking) : colour(z);
      const w = O.width * (foe && !z.locked ? O.trackingWidth : 1) * (z.surge ? FX.surge.widthScale : 1);

      // Body: fill + edge (+ teeth, chevrons), in the zone's colour.
      const body = slot.body;
      body.begin();
      this.fill(body, z, k, 1, inner(z));
      const P = this.outline(z);
      if (hard) this.dashes(body, P, O.profile, w, 1, (z.of - z.left) * FX.unparryable.crawl);
      else this.line(body, P, O.profile, w, 1);
      if (z.shape === 'bolt') this.chevrons(body, z, 1, w);
      body.end();
      body.mat.tint.value.set(hex);
      body.mat.level.value = lvl * (1 + FX.lock.flash * pulse);

      // Accent: the lock's outline rushing in onto the edge, and a Surge rim.
      const acc = slot.accent;
      acc.begin();
      if (pulse > 0) {
        const e = 1 - pulse;   // 0 at the lock -> 1 when the pulse ends
        const s = 1 + (FX.lock.from - 1) * (1 - e) * (1 - e);
        const about = z.shape === 'cone' ? { x: z.x, z: z.z } : centre(z);
        this.line(acc, this.outline(z, s, about), FX.lock.profile, O.width, pulse);
      }
      if (z.surge) this.line(acc, P, FX.surge.profile, O.width, 1, FX.surge.gap);
      acc.end();
      acc.mat.tint.value.set(pulse > 0 ? FX.lock.colour : FX.surge.colour);
      acc.mat.level.value = foe ? Lv.foe : lvl;
    }
    for (; i < this.pool.length; i += 1) { this.pool[i].body.hide(); this.pool[i].accent.hide(); }
    for (const id of this.seen.keys()) if (!alive.has(id)) this.seen.delete(id);
  }

  hide() { for (const p of this.pool) { p.body.hide(); p.accent.hide(); } this.seen.clear(); }

  /** Shows every mesh once under the loading screen, so their first real frame compiles nothing. */
  warm(at) {
    this.lift = FX.lift;
    this.pool.forEach((p, n) => {
      const z = { shape: 'circle', x: at.x + n * 0.1, z: at.z, r: 1 };
      for (const s of [p.body, p.accent]) { s.begin(); this.line(s, this.outline(z), FX.outline.profile, FX.outline.width, 1); s.end(); s.mat.level.value = 0.001; }
    });
  }
}
