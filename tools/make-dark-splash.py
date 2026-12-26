#!/usr/bin/env python3
"""Make the dark launch images from the light ones. Needs Pillow and numpy.

    python3 tools/make-dark-splash.py

The papers are dimmed so the screen is not a flash of white at night, and the
dark wordmark (iOS image only) is recolored to the app's dark-mode text colors.
"""
from pathlib import Path

import numpy as np
from PIL import Image

ASSETS = Path(__file__).resolve().parent.parent / "assets"
DIM = 0.74
INK = (232, 228, 221)  # GLASS
INK_SOFT = (181, 176, 169)  # GOVERNMENT
WORDMARK_TOP = 1020
WORD_GAP = 477  # x between the two words

for name in ("splash-ios", "splash-icon"):
    a = np.array(Image.open(ASSETS / f"{name}.png").convert("RGBA"))
    a[..., :3] = (a[..., :3] * DIM).round().astype("uint8")
    if name == "splash-ios":
        a[WORDMARK_TOP:, :WORD_GAP, :3] = INK
        a[WORDMARK_TOP:, WORD_GAP:, :3] = INK_SOFT
    Image.fromarray(a).save(ASSETS / f"{name}-dark.png", optimize=True)
