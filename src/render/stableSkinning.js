// three.js 0.186 names each skeleton's bone-matrix uniform buffer after its node id
// (`NodeBuffer_987308`), so every SkinnedMesh produced unique vertex shader code and compiled its
// own GPU pipelines: opening the 12-creature lineup added 110 vertex programs and stalled one
// frame for 8.8 s, and every wild spawn paid the same. Naming that one buffer makes identical rigs
// produce identical code. Checked against 0.186.0 only - the version is pinned exactly.
import { ReferenceNode, WGSLNodeBuilder } from 'three/webgpu';

const setNodeType = ReferenceNode.prototype.setNodeType;

ReferenceNode.prototype.setNodeType = function setNodeTypeWithStableName(uniformType) {
  if (this.name === null && this.property === 'skeleton.boneMatrices') this.name = 'boneMatrices';
  return setNodeType.call(this, uniformType);
};

// The same naming problem applies to every uniform-buffer array: an InstancedMesh with up to
// 1024 instances gets `NodeBuffer_<id>` too, so each forest chunk compiled its own shader. Name
// buffers by type, length and group instead; identical layouts then share pipelines.
const getUniformFromNode = WGSLNodeBuilder.prototype.getUniformFromNode;
WGSLNodeBuilder.prototype.getUniformFromNode = function getUniformFromNodeStable(node, type, shaderStage, name = null) {
  if (type === 'buffer' && name === null && node.bufferType) {
    name = `NodeBuffer_${node.bufferType}_${node.bufferCount || 0}_${node.groupNode ? node.groupNode.name : 'g'}`;
  }
  return getUniformFromNode.call(this, node, type, shaderStage, name);
};
