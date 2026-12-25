# Zenithowl, Skoll at the Zenith (docs/designs/finals.md, docs/FINALS-PLAN.md): Galefang's final
# form. Skoll, who at Ragnarok finally catches the sun. Lean and radiant, built opposite to
# Lunavore (Hati, its twin): head high, light on its feet - and it flies (Arnav, 2026-10-23), held
# up by wind-ribbon wings streaming from the shoulders. The sun it caught hangs at its throat as a
# golden medallion, and Gleipnir, snapped, glows gold. Built on fenrir_grand.py.
# The previous version (Galefang's skeleton at 1.6x) is in git history.
from fenrir_grand import make
globals().update(make({
    'colors': {'body': '#2f4f78', 'back': '#182a44', 'belly': '#e6eef2', 'paw': '#182a44', 'nose': '#0b1424',
               'ribbon': '#ffd25a', 'wing': '#f2fbff', 'wingTip': '#7fd8ff', 'sun': '#ffd25a', 'sunGlow': '#ffb020'},
    'muzzle': 1.0, 'ruff': 0.9, 'paw': 0.95, 'chest': 1.05, 'tail': 1.25, 'ears': 1.35,
    'moon': 0, 'horns': 0, 'stars': 0, 'wings': 1, 'sun': 1,
}))
