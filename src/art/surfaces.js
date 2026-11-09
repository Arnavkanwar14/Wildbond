// Ground surface textures: wraps the bytes from surfaceBytes.js (generated in the boot worker) as texture arrays.
//
// Each layer gets an albedo+roughness texel (RGB + A) and a normal texel, packed into two
// DataArrayTextures - one array per map type rather than 12 separate textures, because a
// WebGPU shader stage has a hard limit on sampled textures and the terrain would hit it.
import * as THREE from 'three/webgpu';
import cfg from '../../data/surfaces.json';
import { surfaceBytes } from './surfaceBytes.js';

function arrayTexture(data, size, layers, colorSpace) {
  const tex = new THREE.DataArrayTexture(data, size, size, layers);
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.colorSpace = colorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = cfg.anisotropy;
  tex.needsUpdate = true;
  return tex;
}

/** @returns {{albedo: THREE.DataArrayTexture, normal: THREE.DataArrayTexture, layers: object[], ms: number}} */
export function buildSurfaces(bytes = surfaceBytes()) {
  const started = performance.now();
  const size = cfg.size;
  const count = cfg.layers.length;
  const { albedo, normals } = bytes;
  return {
    albedo: arrayTexture(albedo, size, count, THREE.SRGBColorSpace),
    normal: arrayTexture(normals, size, count, THREE.NoColorSpace),
    layers: cfg.layers,
    cfg,
    ms: Math.round(performance.now() - started),
  };
}
