"""Draws the Lumora mark: a large amber ring (open at the top right, with a spark) around a white
play triangle, on a transparent background — no tile behind it, so it sits on any surface like
modern taskbar icons. Writes packaging/branding/nuvio-astra.png (the file make_icons.py reads).

Usage: python -I draw_lumora.py <repo root>
"""
import math
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

S = 4096  # drawn at 4x, saved at 1024


def gradient(size, c0, c1):
    """Diagonal gradient from the top-left (c0) to the bottom-right (c1)."""
    small = Image.new("RGBA", (256, 256))
    px = small.load()
    for y in range(256):
        for x in range(256):
            t = min(1.0, (x + y) / 510 * 1.15)
            px[x, y] = tuple(int(c0[i] + (c1[i] - c0[i]) * t) for i in range(4))
    return small.resize((size, size), Image.Resampling.BICUBIC)


def main(root: Path, light: bool = False):
    """`light`: the light-theme variant (deeper amber ring, dark play button and spark)."""
    out = root / "apps" / "nuvio-desktop" / "web" / "public" / "lumora-light.png" if light else root / "packaging" / "branding" / "nuvio-astra.png"
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))

    # Ring: fills the canvas (small margin so the 16 px icon keeps transparent corners).
    ring = Image.new("L", (S, S), 0)
    m = S * 0.075
    ImageDraw.Draw(ring).arc((m, m, S - m, S - m), start=-28, end=292, fill=255, width=int(S * 0.13))
    amber = gradient(S, (242, 150, 34, 255), (196, 82, 0, 255)) if light else gradient(S, (255, 214, 120, 255), (236, 118, 18, 255))
    glow = Image.new("RGBA", (S, S), (245, 150, 30, 0))
    glow.putalpha(ring.filter(ImageFilter.GaussianBlur(S * 0.02)).point(lambda v: int(v * (0.18 if light else 0.45))))
    img = Image.alpha_composite(img, glow)
    layer = amber.copy()
    layer.putalpha(ring)
    img = Image.alpha_composite(img, layer)

    # White play triangle with rounded corners, optically centred.
    tri = Image.new("L", (S, S), 0)
    cx, cy, r = S * 0.53, S * 0.5, S * 0.215
    pts = [(cx + r * math.cos(math.radians(a)), cy + r * math.sin(math.radians(a))) for a in (0, 120, 240)]
    ImageDraw.Draw(tri).polygon(pts, fill=255)
    tri = tri.filter(ImageFilter.GaussianBlur(S * 0.018)).point(lambda v: 255 if v > 110 else 0)
    tri = tri.filter(ImageFilter.GaussianBlur(S * 0.002))
    # Thin amber edge under the white so the play button reads on light backgrounds too.
    edge = tri.filter(ImageFilter.MaxFilter(61)).filter(ImageFilter.GaussianBlur(S * 0.002))
    if not light:
        edge_layer = amber.copy()
        edge_layer.putalpha(edge)
        img = Image.alpha_composite(img, edge_layer)
    white = Image.new("RGBA", (S, S), (34, 26, 20, 255) if light else (255, 250, 242, 255))
    white.putalpha(tri)
    img = Image.alpha_composite(img, white)

    # Spark in the ring's opening.
    spark = Image.new("L", (S, S), 0)
    sx, sy, sr = S * 0.80, S * 0.19, S * 0.075
    sp = []
    for i in range(8):
        a = math.radians(i * 45 - 90)
        rr = sr if i % 2 == 0 else sr * 0.3
        sp.append((sx + rr * math.cos(a), sy + rr * math.sin(a)))
    ImageDraw.Draw(spark).polygon(sp, fill=255)
    sl = Image.new("RGBA", (S, S), (214, 112, 6, 255) if light else (255, 228, 160, 255))
    sl.putalpha(spark)
    img = Image.alpha_composite(img, sl)

    img.resize((256, 256) if light else (1024, 1024), Image.Resampling.LANCZOS).save(out)
    print(out)


main(Path(sys.argv[1]))
main(Path(sys.argv[1]), light=True)
