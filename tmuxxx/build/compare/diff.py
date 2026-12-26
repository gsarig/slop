"""Compares the two sets of screenshots: diff.py <folder> <tab>...

Each demo picture is cut to its bottom part, under the drawn title bar. Prints the share of
pixels that differ and writes diff-<tab>.png, the differing pixels in white.
"""
import os
import sys

from PIL import Image, ImageChops

THRESHOLD = 24     # of 255; below it is antialiasing
folder = sys.argv[1]
for tab in sys.argv[2:]:
    app, demo = (Image.open(os.path.join(folder, f"{side}-{tab}.png")).convert("RGB") for side in ("app", "demo"))
    demo = demo.crop((0, demo.height - app.height, demo.width, demo.height))
    if app.size != demo.size:
        print(f"{tab}: {app.size} against {demo.size}")
        continue
    diff = ImageChops.difference(app, demo).convert("L").point(lambda v: 255 if v > THRESHOLD else 0)
    print(f"{tab}: {100 * diff.histogram()[255] / (app.width * app.height):.2f}% differs, inside {diff.getbbox()}")
    diff.save(os.path.join(folder, f"diff-{tab}.png"))
