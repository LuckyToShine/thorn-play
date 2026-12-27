#!/usr/bin/env python3
"""Make labelled stand-in clips, to test cut.py without any gameplay.

    python3 promo/scripts/placeholder.py /tmp/thorn-placeholder

The folder gets a PLACEHOLDER marker, and cut.py refuses to cut from it into
promo/. Never publish these.
"""
import json
import subprocess
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[2]
PROMO = ROOT / "promo"
out = Path(sys.argv[1]).resolve()
if PROMO in (out, *out.parents):
    sys.exit("keep placeholders outside promo/")
out.mkdir(parents=True, exist_ok=True)
(out / "PLACEHOLDER").write_text("stand-in clips, not gameplay\n")
font = ImageFont.truetype(str(ROOT / "BigBlueTerm437.ttf"), 12)
edit = json.loads((PROMO / "edit.json").read_text())
for name in sorted({s["raw"] for v in edit["videos"].values() for s in v["shots"]}):
    im = Image.new("RGB", (480, 270), "#0F3A73")
    d = ImageDraw.Draw(im)
    d.fontmode = "1"
    for x in range(0, 480, 32):
        for y in range(0, 270, 32):
            if (x // 32 + y // 32) % 2:
                d.rectangle([x, y, x + 31, y + 31], fill="#211C2E")
    for i, t in enumerate(("PLACEHOLDER", "NOT GAMEPLAY", name.upper())):
        d.text((240, 128 + i * 14), t, font=font, fill="#FFFFFF", anchor="ma")
    png = out / f"{name}.png"
    im.resize((1920, 1080), Image.NEAREST).save(png)
    subprocess.run(
        ["ffmpeg", "-y", "-loglevel", "error", "-loop", "1", "-framerate", "60", "-t", "10", "-i", png,
         "-f", "lavfi", "-t", "10", "-i", "color=0x8CFBFF:s=32x32:r=60",
         "-filter_complex", "[0][1]overlay=x='mod(t*240,1920)':y=680:shortest=1,"
         f"drawtext=fontfile={ROOT / 'BigBlueTerm437.ttf'}:text='%{{pts\\:hms}}':fontsize=48:"
         "fontcolor=white:x=(w-tw)/2:y=720",
         "-c:v", "libx264", "-crf", "20", "-pix_fmt", "yuv420p", out / f"{name}.mp4"], check=True)
    png.unlink()
    print(out / f"{name}.mp4")
