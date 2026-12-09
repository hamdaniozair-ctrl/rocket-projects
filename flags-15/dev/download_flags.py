"""Step 1: download every flag in countries.CODES into ../flags/ as the original SVG.

Source: flagcdn.com, which serves the Wikimedia Commons flags at each flag's
official aspect ratio (Nepal is not a rectangle, Switzerland is square, Qatar is
long). The SVG files are stored byte-for-byte, so quality and proportions are
exactly the source's.

Also fetches a 320px-wide PNG of each flag into a scratch folder (argv[1]);
those are only used by similarity.py to measure colours and layout.

Usage:  python3 download_flags.py <png-scratch-dir>
"""
import json
import os
import re
import sys
import subprocess
import time

import countries

HERE = os.path.dirname(os.path.abspath(__file__))
FLAGS = os.path.join(HERE, "..", "flags")
DATA = os.path.join(HERE, "..", "data")
UA = "flags-catalogue-builder/1.0"


def fetch(url):
    # curl rather than urllib: this Mac's python.org Python has no CA certificates.
    return subprocess.run(["curl", "-sfL", "-A", UA, url], check=True, capture_output=True).stdout


def svg_size(svg):
    """Width/height from the SVG's viewBox (falls back to width/height attrs)."""
    head = svg[:2000].decode("utf-8", "replace")
    m = re.search(r'viewBox="\s*([-\d.]+)[ ,]+([-\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)', head)
    if m:
        return float(m.group(3)), float(m.group(4))
    w = re.search(r'\swidth="([\d.]+)', head)
    h = re.search(r'\sheight="([\d.]+)', head)
    return float(w.group(1)), float(h.group(1))


def main():
    png_dir = sys.argv[1]
    os.makedirs(FLAGS, exist_ok=True)
    os.makedirs(png_dir, exist_ok=True)
    names = json.loads(fetch("https://flagcdn.com/en/codes.json"))

    catalogue = []
    for code in countries.CODES:
        svg_path = os.path.join(FLAGS, f"{code}.svg")
        if not os.path.exists(svg_path):
            with open(svg_path, "wb") as f:
                f.write(fetch(f"https://flagcdn.com/{code}.svg"))
            time.sleep(0.05)
        png_path = os.path.join(png_dir, f"{code}.png")
        if not os.path.exists(png_path):
            with open(png_path, "wb") as f:
                f.write(fetch(f"https://flagcdn.com/w320/{code}.png"))
            time.sleep(0.05)

        with open(svg_path, "rb") as f:
            w, h = svg_size(f.read())
        catalogue.append({
            "code": code,
            "name": countries.NAME_FIXES.get(code, names[code]),
            "file": f"flags/{code}.svg",
            "width": w,
            "height": h,
            "aspect": round(w / h, 4),
            "status": ("observer" if code in countries.OBSERVERS else
                       "partially recognised" if code in countries.PARTIAL else "UN member"),
        })
        print(code, catalogue[-1]["name"], catalogue[-1]["aspect"])

    catalogue.sort(key=lambda c: c["name"])
    with open(os.path.join(DATA, "catalogue-base.json"), "w") as f:
        json.dump(catalogue, f, indent=1, ensure_ascii=False)
    print(len(catalogue), "flags")


if __name__ == "__main__":
    main()
