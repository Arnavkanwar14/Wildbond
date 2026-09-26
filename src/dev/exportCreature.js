// Dev tool: one species' body (meshes on its body material, with the skeleton) in bind pose as a
// base64 .glb, for the Blender pass (tools/blender/). Used by scripts/checks/export-creature.mjs.
import * as THREE from 'three/webgpu';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { buildCreature, captureLocks } from '../art/creatures.js';

export async function exportCreature(id) {
  const locks = [];
  captureLocks(locks);
  let c;
  try { c = buildCreature(id, { authored: false }); } finally { captureLocks(null); }
  c.group.traverse((o) => {
    if (!o.isMesh) return;
    if (o.material === c.mats.body && !o.userData.outline) { o.material = new THREE.MeshStandardMaterial({ vertexColors: true }); o.name = 'body'; }
    // The eye whites come along as a reference for where the face is (not part of the body).
    else if (o.material === c.mats.sclera && o.isSkinnedMesh) { o.material = new THREE.MeshStandardMaterial({ vertexColors: true }); o.name = 'eyeRef'; }
    else o.visible = false;
  });
  c.group.traverse((o) => { if (o.isSkinnedMesh) o.skeleton.pose(); });
  // The skeleton carries a few unnamed helper bones outside the tree; glTF needs every joint in
  // the scene, so hang them off the root (nothing is weighted to them).
  const root = c.group.getObjectByName('root');
  c.group.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    o.skeleton.bones.forEach((b, i) => { if (!b.parent) { b.name ||= `helper${i}`; root.add(b); } });
  });
  const glb = await new GLTFExporter().parseAsync(c.group, { binary: true, onlyVisible: true });
  const bytes = new Uint8Array(glb);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return { glb: btoa(s), locks };
}
