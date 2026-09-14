// three.js 0.186 names each skeleton's bone-matrix uniform buffer after its node id
// (`NodeBuffer_987308`), so every SkinnedMesh produced unique vertex shader code and compiled its
// own GPU pipelines: opening the 12-creature lineup added 110 vertex programs and stalled one
// frame for 8.8 s, and every wild spawn paid the same. Naming that one buffer makes identical rigs
// produce identical code. Checked against 0.186.0 only - the version is pinned exactly.
import { ReferenceNode } from 'three/webgpu';

const setNodeType = ReferenceNode.prototype.setNodeType;

ReferenceNode.prototype.setNodeType = function setNodeTypeWithStableName(uniformType) {
  if (this.name === null && this.property === 'skeleton.boneMatrices') this.name = 'boneMatrices';
  return setNodeType.call(this, uniformType);
};
