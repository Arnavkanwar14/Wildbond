// Boot worker: the valley's heightfield grids and the ground surface bytes - ~1.4 s of pure CPU
// that used to block the main thread while the creature models (which need the main thread to
// parse) waited. Everything comes back as transferred typed arrays; main.js rebuilds the
// heightfield samplers and the textures over them.
import { buildHeightfield } from './heightfield.js';
import { surfaceBytes } from '../art/surfaceBytes.js';

self.onmessage = ({ data: hearthvale }) => {
  const f = buildHeightfield(hearthvale);
  const s = surfaceBytes();
  const grids = { heights: f.heights, splat: f.splat, zoneIndex: f.zoneIndex, riverMask: f.riverMask };
  self.postMessage({ grids, surfaces: s }, [f.heights.buffer, f.splat.buffer, f.zoneIndex.buffer, f.riverMask.buffer, s.albedo.buffer, s.normals.buffer]);
};
