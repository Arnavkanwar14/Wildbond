"""Procedural looping clips (24 fps) on a named creature rig, as NLA tracks the glTF exporter writes as animations.
Bone names come from blender_rig.name_joints: hips, spine.NN, neck, head, and leg/arm/wing/tail/ear chains with
.L/.R (+ b, c... for more chains of a kind) and .NN, plus finger/toe/spike chains. Armature space: +Z up, the creature
faces -Y, its left is +X (blender_rig turns the armature object for creatures facing another way).
Used by blender_rig.py (idle, wing_flap, tail_sway) and blender_edit.py (any, e.g. walk, attack, roar)."""
import math

from mathutils import Quaternion, Vector

tau = 2 * math.pi


def idx(n):  # 1-based position along its chain (spine.02 -> 2)
    return int(n.rsplit(".", 1)[-1]) if n[-1].isdigit() else 1


def side(n):
    return 1 if ".L" in n else -1 if ".R" in n else 0


def chain(n):  # "leg.L.02" -> "leg.L", "head" -> "head"
    return n.rsplit(".", 1)[0] if n[-1].isdigit() else n


def clip(arm, name, frames, pose):
    """One looping action: pose(bone_name, phase 0..1) -> (world axis, angle) or None per frame, each turn expressed
    in the bone's own rest frame so 'flap about the forward axis' means the same for every bone."""
    import bpy

    act = bpy.data.actions.new(name)
    arm.animation_data_create()
    arm.animation_data.action = act
    for f in range(frames + 1):
        for pb in arm.pose.bones:
            pb.rotation_mode = "QUATERNION"
            turn = pose(pb.name, f / frames)
            if turn:
                axis = (pb.bone.matrix_local.to_3x3().inverted() @ Vector(turn[0])).normalized()
                pb.rotation_quaternion = Quaternion(axis, turn[1])
            else:
                pb.rotation_quaternion = Quaternion()
            pb.keyframe_insert("rotation_quaternion", frame=f + 1)
    track = arm.animation_data.nla_tracks.new()
    track.name = name  # the glTF exporter names each animation after its track
    track.strips.new(name, 1, act)
    arm.animation_data.action = None


def _strike(t):  # attack envelope: rear back (-1 at 0.3), lunge (+1 at 0.5), settle (0 at 1)
    if t < 0.3:
        return -math.sin(t / 0.3 * math.pi / 2)
    if t < 0.5:
        return -1 + 2 * math.sin((t - 0.3) / 0.2 * math.pi / 2)
    return math.cos((t - 0.5) / 0.5 * math.pi / 2)


def clip_defs(arm):
    """name -> (frames, pose fn). Walk phases: legs whose root is in front (smaller Y) pair diagonally with the back
    legs of the other side, as quadrupeds trot; with 2 legs L and R are half a cycle apart."""
    rest = {b.name: b.head_local for b in arm.data.bones}
    legs = sorted({chain(n) for n in rest if n.startswith("leg")})
    ys = {c: rest[c + ".01"].y for c in legs if c + ".01" in rest}
    mid = sorted(ys.values())[len(ys) // 2] if ys else 0

    def phase(c):
        left = side(c) >= 0
        front = len(ys) < 4 or ys.get(c, mid) < mid
        return (0 if left else 0.5) if front else (0.5 if left else 0)

    def walk(n, t):
        if n.startswith("leg"):
            a = tau * (t + phase(chain(n)))
            return ((1, 0, 0), -0.35 * math.sin(a)) if idx(n) == 1 else \
                ((1, 0, 0), 0.4 * max(0.0, math.cos(a))) if idx(n) == 2 else None  # knee bends on the swing
        if n.startswith("arm"):  # counter-swing to the same-side leg
            return ((1, 0, 0), 0.3 * math.sin(tau * (t + (0.5 if side(n) >= 0 else 0)))) if idx(n) == 1 else None
        if n.startswith("tail"):
            return (0, 0, 1), 0.12 * math.sin(tau * t - 0.5 * idx(n))
        if n.startswith("spine"):
            return (0, 1, 0), 0.03 * math.sin(2 * tau * t)
        if n.startswith("wing"):
            return (0, 1, 0), 0.05 * side(n) * math.sin(2 * tau * t)
        return None

    def attack(n, t):
        e = _strike(t)
        if n.startswith(("spine", "neck")) or n == "head":  # +X turn pitches forward/down; turns add up along the
            return (1, 0, 0), (0.1 if n.startswith("spine") else 0.15) * e  # trunk (0.25 each buried Seymour's head)
        if n.startswith("arm"):
            return ((1, 0, 0), -0.7 * e) if idx(n) == 1 else None
        if n.startswith("wing"):
            return (0, 1, 0), 0.3 * side(n) * e
        if n.startswith("tail"):
            return (1, 0, 0), -0.15 * e
        return None

    def roar(n, t):
        r = min(1.0, 2 * math.sin(math.pi * t))  # rise, hold, fall
        if n.startswith("neck") or n == "head":
            shake = 0.03 * math.sin(6 * tau * t) if n == "head" else 0
            return (1, 0, 0), -0.35 * r + shake  # -X turn lifts the head
        if n.startswith("spine"):
            return (1, 0, 0), -0.08 * r
        if n.startswith("wing"):
            return (0, 1, 0), 0.45 * side(n) * r
        if n.startswith("arm"):
            return ((1, 0, 0), -0.3 * r) if idx(n) == 1 else None
        if n.startswith("tail"):
            return (1, 0, 0), 0.2 * r
        return None

    return {
        # breathing, a slow look and small wing/tail drift
        "idle": (48, lambda n, t: ((1, 0, 0), 0.03 * math.sin(tau * t)) if n.startswith(("spine", "neck")) else
                 ((1, 0, 0), 0.06 * math.sin(tau * t + 1)) if n == "head" else
                 ((0, 0, 1), 0.08 * math.sin(tau * t - 0.5 * idx(n))) if n.startswith("tail") else
                 ((0, 1, 0), 0.06 * side(n) * math.sin(tau * t)) if n.startswith("wing") else None),
        # turns add up down a chain, so the swing is mostly at the wing root (0.6 rad per bone tore the membrane)
        "wing_flap": (24, lambda n, t: ((0, 1, 0), (0.45 if idx(n) == 1 else 0.12) * side(n) *
                                        math.sin(tau * t - 0.2 * idx(n))) if n.startswith("wing") else
                      ((1, 0, 0), 0.04 * math.sin(tau * t)) if n.startswith("spine") else None),
        "tail_sway": (36, lambda n, t: ((0, 0, 1), 0.25 * math.sin(tau * t - 0.5 * idx(n))) if n.startswith("tail")
                      else None),
        "walk": (32, walk),
        "attack": (30, attack),
        "roar": (48, roar),
    }


NEEDS = {"wing_flap": "wing", "tail_sway": "tail", "walk": "leg"}  # a clip is pointless without its part


def add_clips(arm, names):
    """Add the named clips, skipping those this rig can't play (wing_flap without wings: it also bobs the spine,
    so 'moves some bone' isn't enough). Returns the names added."""
    defs, added = clip_defs(arm), []
    bones = [b.name for b in arm.data.bones]
    for name in names:
        frames, pose = defs[name]
        need = NEEDS.get(name)
        if (not need or any(n.startswith(need) for n in bones)) and any(pose(n, 0.25) for n in bones):
            clip(arm, name, frames, pose)
            added.append(name)
    return added
