#!/usr/bin/env python3 -I
# SPDX-License-Identifier: GPL-3.0-only
# Copyright (c) 2026 Tuukka Ruhanen
"""Render the app store icons: Aika's face as a square, drawn smooth at any size.

The face's own features: 5-minute ticks on the screen edge, a broad hour hand with a cut tip, a minute hand
that runs off the edge, the pivot dot, the background-coloured outline between overlapping parts, and two
widget values in the bottom corners. Supersampled and downscaled with LANCZOS; the geometry is in units of
the icon edge. The digits are DIN Condensed Bold (a macOS font), the closest to the watch's Gothic Bold.

Usage: python3 -I tools/make_store_icons.py [--ink=R,G,B] [--bg=R,G,B] [--no-values] OUT_DIR
Writes icon-144.png and icon-80.png to OUT_DIR.
"""
import math
import sys
from PIL import Image, ImageDraw, ImageFont

SS = 16  # supersampling factor
FONT = "/System/Library/Fonts/Supplemental/DIN Condensed Bold.ttf"
HUB = (0.5, 0.5)
HOUR = dict(deg=304, width=0.235, length=0.40, tail=0.03, tip=0.09)
MINUTE = dict(deg=52, width=0.165, length=1.0, tail=0.105, tip=0)
OUTLINE = 0.022
PIVOT_R = 0.030
TICK_LEN, TICK_HALF_W = 0.062, 0.024
VALUES = (("14°", 0.09, "ls"), ("63", 0.915, "rs"))   # text, x, anchor
VALUE_SIZE, VALUE_BASE = 0.36, 0.925


def render(size, ink=(0, 0, 0), bg=(255, 255, 255), values=True):
    n = size * SS
    img = Image.new("RGB", (n, n), bg)
    d = ImageDraw.Draw(img)

    def direction(deg):
        a = math.radians(deg)
        return math.sin(a), -math.cos(a)

    def poly(origin, u, points, fill):   # points = (along u, across u)
        d.polygon([((origin[0] + u[0] * a - u[1] * b) * n, (origin[1] + u[1] * a + u[0] * b) * n)
                   for a, b in points], fill=fill)

    for k in range(12):
        u = direction(k * 30)
        r = 0.5 / max(abs(u[0]), abs(u[1]))   # the edge of the square in this direction
        w = TICK_HALF_W
        poly((0.5, 0.5), u, [(r + 0.05, -w), (r + 0.05, w), (r - TICK_LEN, w), (r - TICK_LEN, -w)], ink)

    def hand(deg, width, length, tail, tip):
        for g, fill in ((OUTLINE, bg), (0, ink)):
            h, end, start = width / 2 + g, length + g, -tail - g
            head = [(end - tip, h), (end, h * 0.42), (end, -h * 0.42), (end - tip, -h)] if tip else [(end, h), (end, -h)]
            poly(HUB, direction(deg), [(start, -h), (start, h)] + head, fill)

    hand(**HOUR)
    hand(**MINUTE)
    x, y = HUB
    d.ellipse([(x - PIVOT_R) * n, (y - PIVOT_R) * n, (x + PIVOT_R) * n, (y + PIVOT_R) * n], fill=bg)
    if values:   # over the hands, as on the watch
        font = ImageFont.truetype(FONT, round(VALUE_SIZE * n))
        for text, vx, anchor in VALUES:
            pos = (vx * n, VALUE_BASE * n)
            d.text(pos, text, font=font, fill=ink, anchor=anchor, stroke_width=round(OUTLINE * n), stroke_fill=bg)
            d.text(pos, text, font=font, fill=ink, anchor=anchor)
    return img.resize((size, size), Image.LANCZOS)


def main(argv):
    opts = {}
    args = []
    for a in argv:
        if a.startswith(("--ink=", "--bg=")):
            key, value = a[2:].split("=")
            opts[key] = tuple(int(v) for v in value.split(","))
        elif a == "--no-values":
            opts["values"] = False
        else:
            args.append(a)
    if len(args) != 1 or args[0].startswith("--"):
        sys.exit(__doc__)
    for s in (144, 80):
        render(s, **opts).save(f"{args[0]}/icon-{s}.png")


if __name__ == "__main__":
    main(sys.argv[1:])
