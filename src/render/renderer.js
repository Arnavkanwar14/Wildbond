// The renderer and its post-processing chain.
//
// WebGPU when the browser has it (verified in Arnav's Brave), WebGL 2 otherwise - three.js
// picks the backend itself. The scene renders once into a pass that also writes view-space
// normals, which ground-truth ambient occlusion (GTAO) reads. Then, in order: bloom, the zone
// colour grade (linear HDR), tone mapping + sRGB, SMAA, a light sharpen.
import * as THREE from 'three/webgpu';
import { pass, vec4, renderOutput } from 'three/tsl';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { denoise } from 'three/addons/tsl/display/DenoiseNode.js';
import { smaa } from 'three/addons/tsl/display/SMAANode.js';
import { sharpen } from 'three/addons/tsl/display/SharpenNode.js';
import cfg from '../../data/render.json';
import { createGrade } from './grade.js';
import './stableSkinning.js';

export async function createRenderer(container) {
  const renderer = new THREE.WebGPURenderer({ antialias: false, trackTimestamp: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, cfg.pixelRatioMax));
  renderer.setSize(window.innerWidth, window.innerHeight);
  // Khronos PBR Neutral keeps authored albedo hues; AgX desaturated the whole valley.
  const TONE = { neutral: THREE.NeutralToneMapping, agx: THREE.AgXToneMapping, aces: THREE.ACESFilmicToneMapping };
  renderer.toneMapping = TONE[cfg.toneMapping] ?? THREE.NeutralToneMapping;
  renderer.toneMappingExposure = cfg.exposure;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;   // PCFSoft was removed from the WebGPU path
  container.appendChild(renderer.domElement);
  // A lost GPU device (driver reset, out of memory) left a silent black screen (2026-09-19). Keep three's
  // own handling (it logs and marks the renderer lost) and tell the game, which saves and offers a reload.
  renderer.onDeviceLost = (info) => {
    renderer._onDeviceLost(info);
    window.dispatchEvent(new CustomEvent('wildbond:gpulost', { detail: info }));
  };
  await renderer.init();

  const backend = renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL 2';
  const camera = new THREE.PerspectiveCamera(cfg.fov, window.innerWidth / window.innerHeight, cfg.near, cfg.far);
  const scene = new THREE.Scene();

  const pipeline = new THREE.RenderPipeline(renderer);
  const scenePass = pass(scene, camera);
  // No normal target: AO rebuilds normals from depth. A see-through quad (smoke, sparks, fireflies)
  // wrote its normal over the whole quad, and AO shaded a dark square behind every smoke puff;
  // effects never write depth, so depth-only AO cannot see them. (2026-09-24)
  const color = scenePass.getTextureNode('output');
  let node = color;

  let aoPass = null;
  if (cfg.ao.enabled) {
    aoPass = ao(scenePass.getTextureNode('depth'), null, camera);
    aoPass.resolutionScale = cfg.ao.resolutionScale;
    aoPass.radius.value = cfg.ao.radius;
    aoPass.distanceExponent.value = cfg.ao.distanceExponent;
    aoPass.thickness.value = cfg.ao.thickness;
    aoPass.scale.value = cfg.ao.scale;
    aoPass.samples.value = cfg.ao.samples;
    // GTAO leaves per-pixel noise for a filter to remove; unfiltered it read as grain on every
    // creature's skin. The denoise is edge-aware (depth + normal) and runs at the AO resolution.
    const occlusion = cfg.ao.denoise
      ? denoise(aoPass.getTextureNode(), scenePass.getTextureNode('depth'), null, camera)
      : aoPass.getTextureNode();
    node = vec4(color.rgb.mul(occlusion.r), color.a);
  }

  let bloomPass = null;
  if (cfg.bloom.enabled) {
    bloomPass = bloom(node, cfg.bloom.strength, cfg.bloom.radius, cfg.bloom.threshold);
    node = node.add(bloomPass);
  }

  const grade = createGrade();
  if (cfg.grade !== false) node = grade.apply(node);

  // Tone mapping and sRGB here, so anti-aliasing and sharpening see the final image.
  pipeline.outputColorTransform = false;
  node = renderOutput(node);
  if (cfg.antialias === 'smaa') node = smaa(node);
  if (cfg.sharpen > 0) node = sharpen(node, cfg.sharpen);
  pipeline.outputNode = node;

  const resize = () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    for (const fn of resizeListeners) fn();
  };
  const resizeListeners = [];
  window.addEventListener('resize', resize);

  return {
    renderer, scene, camera, pipeline, backend, aoPass, bloomPass, grade,
    onResize: (fn) => resizeListeners.push(fn),
    render: () => pipeline.render(),
    /** Resolves GPU timing for the frames rendered since the last call, in milliseconds. */
    async gpuTime() {
      if (!renderer.backend.trackTimestamp) return null;
      await renderer.resolveTimestampsAsync('render');
      return renderer.info.render.timestamp;
    },
  };
}
