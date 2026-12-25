# Thermarch, the Dragon King (docs/designs/finals.md, docs/FINALS-PLAN.md): Scaldrin's final form,
# after Longwang, the dragon kings of the waters who command the rain. Built OPPOSITE to
# Salamagnus so the two Hearth finals never read as a recolour: shorter, broader and tightly
# coiled, head carried high; jade scales, a crown of pearl-white antlers, a steam mane and beard,
# Scaldrin's shell grown into armour plates down the spine, a rain cloud riding above its back,
# and the pearl of the waters (the kappa's dish) warm with the hearth fire inside.
# The newt-bodied version is in git history.
from lung_grand import make
globals().update(make({
    'colors': {
        'body': '#23707e', 'bodyDk': '#0f3246', 'scale': '#164d5c', 'belly': '#d8ebe4', 'bellyDk': '#a9cfc6',
        'plate': '#0f3a44', 'antler': '#e8efe9', 'antlerTip': '#ffffff', 'flameRoot': '#cfe6ee', 'flameTip': '#ffffff',
        'claw': '#0b2228', 'pearl': '#fff2d8', 'pearlGlow': '#ff9b45', 'cloud': '#e6edf3', 'cloudDk': '#8796a8',
    },
    'girth': 1.25, 'muzzle': 0.9, 'mane': 0.85, 'antlers': 1.25, 'whiskers': 1.1, 'glow': 0.35,
    'ridge': 'plates', 'beard': 1.0, 'cloud': 1,
}))
