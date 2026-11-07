// Graphics tiers (data/quality.json). Imported first in main.js: it merges the chosen tier over the render and
// vegetation settings before any module builds from them, so a tier change needs a restart.
import q from '../../data/quality.json';
import render from '../../data/render.json';
import veg from '../../data/vegetation.json';

const merge = (dst, src) => {
  for (const [k, v] of Object.entries(src)) {
    if (v && typeof v === 'object' && !Array.isArray(v)) merge((dst[k] ??= {}), v);
    else dst[k] = v;
  }
};

let saved;
try { saved = JSON.parse(localStorage.getItem('wildbond.settings') || '{}').graphics; } catch { /* storage blocked */ }
const forced = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('quality') : null;

export const TIERS = Object.keys(q.tiers);
/** The tier this run uses. */
export const tier = q.tiers[forced] ? forced : q.tiers[saved] ? saved : q.default;
/** False on a first run (nothing stored, nothing forced): the title benchmark picks the tier. */
export const chosen = Boolean(q.tiers[forced] || q.tiers[saved]);

merge(render, q.tiers[tier].render || {});
merge(veg, q.tiers[tier].vegetation || {});

/** Median GPU ms per frame over bench.seconds of normal play (null without GPU timestamps). */
export async function bench(gfx) {
  const samples = [];
  const end = performance.now() + q.bench.seconds * 1000;
  while (performance.now() < end) {
    await new Promise((r) => requestAnimationFrame(r));
    const ms = await gfx.gpuTime().catch(() => null);
    if (ms) samples.push(ms);
  }
  if (!samples.length) return null;
  samples.sort((a, b) => a - b);
  return samples[samples.length >> 1];
}

/** The tier for a benchmark measured on this tier's settings. */
export function pickTier(ms) {
  if (ms === null) return q.default;
  return ms < q.bench.highBelowMs ? 'high' : ms > q.bench.lowAboveMs ? 'low' : 'medium';
}
