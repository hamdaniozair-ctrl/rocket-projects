"""Step 2a: measure how alike every pair of flags looks.

Three measurements per pair, each 0..1 (1 = identical):
  layout    - colour at the same spot: both flags squashed to 36x24 cells,
              compared cell by cell in CIELAB (perceptual colour space).
  palette   - share of area in each named flag colour (red, white, ...),
              compared as histogram overlap. Ignores where the colours are.
  structure - where the colour boundaries are (stripes, crosses, triangles),
              ignoring which colours. Catches Denmark vs Sweden etc.

Layout and structure are also measured with the second flag rotated
(90/180/270 degrees) and mirrored, on square-resampled copies; the best of
those counts at a small discount (ROTATED_WEIGHT). So Belgium vs Germany
(same colours, stripes turned) and Ireland vs Cote d'Ivoire (mirrored) score
high, but a same-orientation twin still ranks above a rotated one.

score = 0.45 layout + 0.30 palette + 0.25 structure, stored as 0..100.

Needs Pillow + numpy (run with a venv that has them):
  <venv>/bin/python similarity.py <png-dir>
Writes ../data/similarity.json
"""
import json
import os
import sys

import numpy as np
from PIL import Image, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(HERE, "..", "data")

# Named colours a flag is made of. Several shades map to one name.
PROTOTYPES = [
    ("red", (206, 17, 38)), ("red", (230, 50, 50)), ("red", (175, 20, 40)),
    ("maroon", (128, 20, 40)), ("maroon", (140, 30, 50)),
    ("orange", (255, 130, 0)), ("orange", (240, 100, 20)),
    ("yellow", (252, 209, 22)), ("yellow", (255, 230, 0)), ("yellow", (220, 170, 40)),
    ("green", (0, 135, 81)), ("green", (0, 100, 50)), ("green", (20, 160, 60)), ("green", (0, 80, 40)),
    ("lightblue", (100, 170, 225)), ("lightblue", (60, 150, 210)), ("lightblue", (0, 175, 200)),
    ("blue", (0, 56, 168)), ("blue", (0, 40, 104)), ("blue", (30, 80, 180)), ("blue", (0, 20, 80)),
    ("white", (255, 255, 255)), ("white", (235, 235, 235)),
    ("black", (0, 0, 0)), ("black", (40, 40, 40)),
]
ROTATED_WEIGHT = 0.92
NAMES = ["red", "maroon", "orange", "yellow", "green", "lightblue", "blue", "white", "black"]


def srgb_to_lab(rgb):
    """rgb: (...,3) uint8 -> (...,3) float Lab (D65)."""
    c = rgb.astype(np.float64) / 255.0
    c = np.where(c > 0.04045, ((c + 0.055) / 1.055) ** 2.4, c / 12.92)
    m = np.array([[0.4124, 0.3576, 0.1805], [0.2126, 0.7152, 0.0722], [0.0193, 0.1192, 0.9505]])
    xyz = c @ m.T / np.array([0.95047, 1.0, 1.08883])
    f = np.where(xyz > 0.008856, np.cbrt(xyz), 7.787 * xyz + 16 / 116)
    L = 116 * f[..., 1] - 16
    a = 500 * (f[..., 0] - f[..., 1])
    b = 200 * (f[..., 1] - f[..., 2])
    return np.stack([L, a, b], axis=-1)


PROTO_LAB = srgb_to_lab(np.array([p[1] for p in PROTOTYPES], dtype=np.uint8))
PROTO_IDX = np.array([NAMES.index(p[0]) for p in PROTOTYPES])


def load_rgb(path):
    im = Image.open(path).convert("RGBA")
    bg = Image.new("RGBA", im.size, (255, 255, 255, 255))  # Nepal's transparent corner -> white
    return Image.alpha_composite(bg, im).convert("RGB")


def edge_map(im, size):
    """Colour-boundary map: big Lab jumps between neighbouring pixels, blurred, unit length."""
    lab_e = srgb_to_lab(np.asarray(im.resize(size, Image.BOX)))
    gx = np.zeros(lab_e.shape[:2]); gy = np.zeros(lab_e.shape[:2])
    gx[:, 1:] = np.linalg.norm(lab_e[:, 1:] - lab_e[:, :-1], axis=-1)
    gy[1:, :] = np.linalg.norm(lab_e[1:] - lab_e[:-1], axis=-1)
    edges = ((np.maximum(gx, gy) > 18) * 255).astype(np.uint8)
    edges = np.asarray(Image.fromarray(edges).filter(ImageFilter.GaussianBlur(2.0)), dtype=float)
    norm = np.linalg.norm(edges)
    return edges / norm if norm else edges


def transforms(a):
    """Rotations and mirror images of a square (H,W,...) array."""
    return [np.rot90(a, 1), np.rot90(a, 2), np.rot90(a, 3), a[:, ::-1], a[::-1, :]]


def features(path):
    im = load_rgb(path)
    small = np.asarray(im.resize((36, 24), Image.BOX))
    lab_grid = srgb_to_lab(small)
    lab_sq = srgb_to_lab(np.asarray(im.resize((24, 24), Image.BOX)))

    mid = np.asarray(im.resize((120, 80), Image.BOX))
    lab_mid = srgb_to_lab(mid).reshape(-1, 3)
    d = ((lab_mid[:, None, :] - PROTO_LAB[None, :, :]) ** 2).sum(-1)
    names = PROTO_IDX[d.argmin(1)]
    hist = np.bincount(names, minlength=len(NAMES)).astype(float)
    hist /= hist.sum()

    edges = edge_map(im, (72, 48))
    edges_sq = edge_map(im, (48, 48))
    return lab_grid, hist, edges.ravel(), lab_sq, edges_sq


def main():
    png_dir = sys.argv[1]
    cat = json.load(open(os.path.join(DATA, "catalogue-base.json")))
    codes = [c["code"] for c in cat]
    feats = [features(os.path.join(png_dir, f"{c}.png")) for c in codes]
    n = len(codes)

    grids = np.stack([f[0] for f in feats])           # n,24,36,3
    hists = np.stack([f[1] for f in feats])           # n,9
    edges = np.stack([f[2] for f in feats])           # n,E

    de = np.zeros((n, n))
    for i in range(n):
        de[i] = np.linalg.norm(grids - grids[i], axis=-1).mean(axis=(1, 2))
    layout = np.exp(-de / 30.0)
    palette = np.minimum(hists[:, None, :], hists[None, :, :]).sum(-1)
    structure = np.clip(edges @ edges.T, 0, 1)

    # Same again with the second flag rotated / mirrored (square copies).
    sq = np.stack([f[3] for f in feats])              # n,24,24,3
    esq = np.stack([f[4] for f in feats])             # n,48,48
    lay_t = np.zeros((n, n)); str_t = np.zeros((n, n))
    for t in range(5):
        sq_t = np.stack([transforms(x)[t] for x in sq])
        e_t = np.stack([transforms(x)[t] for x in esq]).reshape(n, -1)
        for i in range(n):
            lay_t[i] = np.maximum(lay_t[i], np.exp(-np.linalg.norm(sq_t - sq[i], axis=-1).mean(axis=(1, 2)) / 30.0))
        str_t = np.maximum(str_t, np.clip(esq.reshape(n, -1) @ e_t.T, 0, 1))
    lay_t = np.maximum(lay_t, lay_t.T); str_t = np.maximum(str_t, str_t.T)
    layout = np.maximum(layout, ROTATED_WEIGHT * lay_t)
    structure = np.maximum(structure, ROTATED_WEIGHT * str_t)
    score = 0.45 * layout + 0.30 * palette + 0.25 * structure
    np.fill_diagonal(score, 1.0)

    out = {
        "codes": codes,
        "colour_names": NAMES,
        "palettes": {c: {NAMES[k]: round(float(hists[i, k]), 3) for k in range(len(NAMES)) if hists[i, k] >= 0.03}
                     for i, c in enumerate(codes)},
        "matrix": [[int(round(100 * score[i, j])) for j in range(n)] for i in range(n)],
        "parts": {"layout": [[int(round(100 * layout[i, j])) for j in range(n)] for i in range(n)],
                  "palette": [[int(round(100 * palette[i, j])) for j in range(n)] for i in range(n)],
                  "structure": [[int(round(100 * structure[i, j])) for j in range(n)] for i in range(n)]},
    }
    with open(os.path.join(DATA, "similarity.json"), "w") as f:
        json.dump(out, f, separators=(",", ":"))

    # Quick report: each flag's 5 nearest neighbours.
    for i, c in enumerate(codes):
        order = np.argsort(-score[i])[1:6]
        print(c, " ".join(f"{codes[j]}:{int(100*score[i,j])}" for j in order))


if __name__ == "__main__":
    main()
