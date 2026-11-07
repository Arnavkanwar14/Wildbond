# Retarget a Mesh2Motion clip (CC0, github.com/Mesh2Motion/mesh2motion-app, static/assets/<rig>/animations/*.glb) onto
# the game's quadruped skeleton (Arnav 2026-11-07: shippable animation, UniMate is non-commercial). The game's bones
# have no rest rotation and share one frame (+Z forward, Y up), so each game bone's world rotation is simply the
# matching source bone's world rotation change from its rest pose; its local rotation follows from its parent's.
# The hips' movement is stored as a fraction of the source's hip height, so the game scales it to each creature.
#   blender -b -P tools/blender/m2m_retarget.py -- <rig: horse|fox|dragon> <clip.glb> <out.json>
import json
import sys

import bpy
from mathutils import Matrix

rig, src, out = sys.argv[sys.argv.index("--") + 1:]

# game bone -> source bone (horse, fox, dragon, kaiju). Ears and tail are left to the game's secondary motion.
LEGS = {
    "horse": {"shoulder": "front_leg_upper", "fore": "front_leg_lower", "paw": "front_leg_ankle",
              "thigh": "back_leg_lower", "hock": "back_leg_ankle", "foot": "back_leg_foot"},
    "fox": {"shoulder": "front_leg_upper", "fore": "front_leg_lower", "paw": "front_leg_ankle",
            "thigh": "back_leg_upper", "hock": "back_leg_lower", "foot": "back_leg_ankle"},
    "dragon": {"shoulder": "front_leg", "fore": "front_ankle", "paw": "front_foot",
               "thigh": "back_leg", "hock": "back_ankle", "foot": "back_foot"},
    # a biped monster: its arms drive the front-leg chain (crouching bipeds like Zaratusk bind their arms there)
    "kaiju": {"shoulder": "front_leg_upper", "fore": "front_leg_lower", "paw": "hand",
              "thigh": "back_leg_upper", "hock": "back_leg_lower", "foot": "back_leg_ankle"},
}[rig]
BODY = {
    "horse": {"hips": "hips", "spine": "spine_2", "chest": "spine_3", "neck": "spine_5", "head": "head"},
    "fox": {"hips": "hips", "spine": "spine_2", "chest": "spine_3", "neck": "spine_5", "head": "head"},
    "dragon": {"hips": "hips", "spine": "spine_1", "chest": "spine_2", "neck": "spine_4", "head": "head"},
    "kaiju": {"hips": "hips", "spine": "spine_2", "chest": "spine_3", "neck": "spine_5", "head": "head"},
}[rig]
MAP = dict(BODY)
for side, s in (("L", "l"), ("R", "r")):
    for g, b in LEGS.items():
        MAP[g + side] = f"{b}_{s}"
    if rig == "dragon":
        for i, b in enumerate(("wing_1", "wing_3", "wing_5")):
            MAP[f"wing{side}{i}"] = f"{b}_{s}"
# the game's hierarchy (quadruped plan in src/art/creatures.js)
PARENT = {"hips": None, "spine": "hips", "chest": "spine", "neck": "chest", "head": "neck"}
for side in "LR":
    PARENT.update({f"shoulder{side}": "chest", f"fore{side}": f"shoulder{side}", f"paw{side}": f"fore{side}",
                   f"thigh{side}": "hips", f"hock{side}": f"thigh{side}", f"foot{side}": f"hock{side}",
                   f"wing{side}0": "chest", f"wing{side}1": f"wing{side}0", f"wing{side}2": f"wing{side}1"})
order = [b for b in PARENT if b in MAP]

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
arm = next(o for o in bpy.context.scene.objects if o.type == "ARMATURE")
act = arm.animation_data.action
f0, f1 = (int(round(x)) for x in act.frame_range)
fps = bpy.context.scene.render.fps
C = Matrix(((1, 0, 0), (0, 0, 1), (0, -1, 0)))  # Blender -> glTF axes
M = C @ arm.matrix_world.to_3x3()
Mi = M.inverted()
rest = {b.name: b.matrix_local.to_3x3() for b in arm.data.bones}
hip_rest = C @ (arm.matrix_world @ arm.data.bones["hips"].head_local)
H = hip_rest.y

tracks = {b: [] for b in order}
hips = []
for f in range(f0, f1 + 1):
    bpy.context.scene.frame_set(f)
    W = {}
    for g in order:
        pb = arm.pose.bones[MAP[g]]
        d = M @ pb.matrix.to_3x3() @ rest[MAP[g]].inverted() @ Mi  # world rotation change, glTF frame
        W[g] = d
        p = PARENT[g]
        local = (W[p].inverted() @ d) if p else d
        q = local.to_quaternion()
        tracks[g] += [q.x, q.y, q.z, q.w]  # three.js order
    h = C @ (arm.matrix_world @ arm.pose.bones["hips"].matrix.translation) - hip_rest
    hips += [h.x / H, h.y / H, h.z / H]

n = f1 - f0 + 1
# keep quaternions on one hemisphere so the game's slerp never takes the long way round
for v in tracks.values():
    for i in range(4, len(v), 4):
        if sum(v[i + k] * v[i - 4 + k] for k in range(4)) < 0:
            v[i:i + 4] = [-x for x in v[i:i + 4]]
json.dump({"source": f"Mesh2Motion {rig}/{src.replace(chr(92), '/').split('/')[-1]} (CC0)", "fps": fps, "frames": n,
           "duration": (n - 1) / fps, "tracks": {k: [round(x, 5) for x in v] for k, v in tracks.items()},
           "hips": [round(x, 5) for x in hips]}, open(out, "w"))
print("CLIP", out, n, "frames", len(order), "bones")
