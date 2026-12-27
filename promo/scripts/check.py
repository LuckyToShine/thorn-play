#!/usr/bin/env python3
"""Check the promo kit: overlays, copy, protected files and, if cut, the drafts.

    python3 promo/scripts/check.py                  # checks promo/
    python3 promo/scripts/check.py --out <folder>   # checks cuts made elsewhere
"""
import argparse
import json
import re
import subprocess
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
PROMO = ROOT / "promo"
EDIT = json.loads((PROMO / "edit.json").read_text())
PALETTE = {"211C2E", "0F3A73", "0773B3", "09B0E0", "24E1FF", "8CFBFF", "161221", "FFD700"}
PROTECTED = ["thorn.wasm", "gl.js", "audio.js", "CNAME", ".nojekyll"]
BANNED = re.compile(r"\b(spires?|water|tide|hum|hums|humming|sing\w*|song|drown\w*|giant|"
                    r"plants?|vines?|lea(f|ves)|fire|flames?|burn\w*)\b", re.I)
bad = 0


def report(ok, text):
    global bad
    bad += not ok
    print(("ok    " if ok else "FAIL  ") + text)


def sh(*cmd):
    return subprocess.run([str(c) for c in cmd], capture_output=True, text=True, cwd=ROOT)


def colours(im):
    im = im.convert("RGBA")
    return {"%02X%02X%02X" % c[:3] for _, c in im.getcolors(1 << 24) if c[3]}


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--out", type=Path, default=PROMO)
    a = p.parse_args()

    odd, grid = set(), []
    for f in sorted((PROMO / "cards").glob("*.png")):
        im = Image.open(f).convert("RGBA")
        odd |= colours(im) - PALETTE
        small = im.resize((im.width // 4, im.height // 4), Image.NEAREST)
        if small.resize(im.size, Image.NEAREST).tobytes() != im.tobytes():
            grid.append(f.name)
    report(not odd, f"overlay colours are in the locked palette {sorted(odd) or ''}")
    report(not grid, f"every overlay sits on the 4 px art grid {grid or ''}")

    z, worst = EDIT["safe_zone_short"], []
    for s in EDIT["videos"]["short"]["shots"]:
        for i in range(len(s["lines"])):
            b = Image.open(PROMO / "cards" / f"{s['id']}-{i + 1}.png").getchannel("A").getbbox()
            if b[0] < z["left"] or b[1] < z["top"] or b[2] > z["right"] or b[3] > z["bottom"]:
                worst.append((s["id"], i + 1, b))
    report(not worst, f"short: all text is inside the safe zone {worst or ''}")

    for name, v in EDIT["videos"].items():
        im = Image.open(PROMO / "cards" / f"watermark-{name}.png")
        alpha = {c[3] for _, c in im.getcolors() if c[3]}
        x0, _, x1, _ = im.getchannel("A").getbbox()
        centred = abs((x0 + x1) / 2 - v["size"][0] / 2) <= 8
        report(alpha == {64} and centred, f"{name}: watermark opacity {[round(x / 255, 2) for x in alpha]}, centred, no box")

    copy = [line[0] for v in EDIT["videos"].values() for s in v["shots"] for line in s["lines"]]
    hits = [c for c in copy if BANNED.search(c)]
    report(not hits, f"no banned motif or lore word in {len(copy)} lines of copy {hits or ''}")

    base = sh("git", "merge-base", "HEAD", "origin/main").stdout.strip()
    changed = sh("git", "diff", "--name-only", base).stdout.split()
    changed += sh("git", "ls-files", "--others", "--exclude-standard").stdout.split()
    outside = [c for c in changed if not c.startswith("promo/")]
    report(bool(base) and not outside, f"only promo/ differs from main {outside or ''}")
    report(not set(changed) & set(PROTECTED), "protected files untouched")

    limits = {"short": (15, 20), "trailer": (20, 30)}
    for name, v in EDIT["videos"].items():
        f = a.out / v["out"]
        if not f.exists():
            print(f"--    {v['out']}: not cut yet")
            continue
        info = json.loads(sh("ffprobe", "-v", "error", "-show_streams", "-show_format", "-of", "json", f).stdout)
        vid = next(s for s in info["streams"] if s["codec_type"] == "video")
        aud = next((s for s in info["streams"] if s["codec_type"] == "audio"), None)
        dur, (lo, hi) = float(info["format"]["duration"]), limits[name]
        report([vid["width"], vid["height"]] == v["size"], f"{name}: {vid['width']}x{vid['height']}")
        report(lo <= dur <= hi, f"{name}: {dur:.2f} s, {vid['nb_frames']} frames at {vid['r_frame_rate']}")
        report(vid["codec_name"] == "h264" and vid["pix_fmt"] == "yuv420p", f"{name}: {vid['codec_name']} {vid['pix_fmt']}")
        report(aud is not None and abs(float(aud["duration"]) - float(vid["duration"])) < .1, f"{name}: audio is as long as the picture")
        err = sh("ffmpeg", "-hide_banner", "-nostats", "-i", f, "-vf", "blackdetect=d=0.1:pix_th=0.06",
                 "-af", "ebur128=peak=true", "-f", "null", "-").stderr
        lufs = float(re.findall(r"I:\s+(-?[\d.]+) LUFS", err)[-1])
        peak = float(re.findall(r"Peak:\s+(-?[\d.]+) dBFS", err)[-1])
        report(-15.5 <= lufs <= -12.5 and peak <= -1, f"{name}: {lufs} LUFS, true peak {peak} dBFS")
        report("black_start" not in err, f"{name}: no black screen, at the end or anywhere")
        note = info["format"].get("tags", {}).get("comment", "")
        if "PLACEHOLDER" in note:
            report(a.out.resolve() != PROMO, f"{name}: PLACEHOLDER clips, a layout test and not a draft")
    raise SystemExit(bool(bad))


if __name__ == "__main__":
    main()
