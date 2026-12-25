# Salamagnus, the Torch Dragon (docs/designs/finals.md, docs/FINALS-PLAN.md): Embercoil's final
# form, after Zhulong. A lóng on its own hovering skeleton (src/art/plans/dragon.js), lofted by
# lung_grand.py: crimson carp scales, a gold scute belly, a mane and dorsal ridge of fire
# (Cinderlet's gills, grown up), flame whiskers, ember-tipped antlers, a flame tail light and a
# molten pearl. Pilot approved by Arnav 2026-10-24. The newt-bodied version is in git history.
from lung_grand import make
globals().update(make({
    'colors': {
        'body': '#b8281a', 'bodyDk': '#7a140c', 'scale': '#8e1c10', 'belly': '#f2b24a', 'bellyDk': '#c47a22',
        'antler': '#3a1a12', 'antlerTip': '#ffb03a', 'flameRoot': '#c2260e', 'flameTip': '#ffe07a',
        'claw': '#2a1410', 'pearl': '#ffe8a0', 'pearlGlow': '#ffa21a',
    },
    'muzzle': 1.0, 'mane': 1.0, 'antlers': 1.0, 'whiskers': 1.0,
}))
