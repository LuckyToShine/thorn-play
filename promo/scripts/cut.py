#!/usr/bin/env python3
"""Cut the drafts and the contact sheet from raw captures with FFmpeg.

    python3 promo/scripts/cut.py short trailer sheet
    python3 promo/scripts/cut.py short --print      # show the ffmpeg command

Raw clips are read from promo/raw/<name>.(mp4|webm|mkv|mov); --raw and --out
change the folders. Every cut lands on a bar of the song (108 BPM, 3 beats).
"""
import argparse
import json
import re
import shlex
import subprocess
import sys
import tempfile
from fractions import Fraction
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[2]
PROMO = ROOT / "promo"
CARDS = PROMO / "cards"
EDIT = json.loads((PROMO / "edit.json").read_text())
BEAT = Fraction(60, EDIT["music"]["bpm"])
BAR = BEAT * EDIT["music"]["bar_beats"]
MUSIC = ROOT / EDIT["music"]["file"]


def run(cmd, **kw):
    return subprocess.run([str(c) for c in cmd], check=True, **kw)


def find_raw(folder, name):
    for ext in ("mp4", "webm", "mkv", "mov"):
        p = folder / f"{name}.{ext}"
        if p.exists():
            return p
    sys.exit(f"missing capture: {folder / name}.(mp4|webm|mkv|mov)")


def is_placeholder(folder):
    return (folder / "PLACEHOLDER").exists()


def probe_size(path):
    out = run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
               "stream=width,height", "-of", "csv=p=0", path], capture_output=True, text=True).stdout
    return tuple(int(n) for n in out.strip().strip(",").split(","))


def frame_filter(shot, src):
    """Integer scaling only: 1x or 2x nearest-neighbour, never resampled."""
    kind, (w, h) = shot["frame"], src
    if kind == "native":
        need, f = (1920, 1080), "null"
    elif kind == "full":        # 540x960 of the 1080p picture, doubled
        x, y = shot["crop"]
        need, f = (x + 540, y + 960), f"crop=540:960:{x}:{y},scale=1080:1920:flags=neighbor"
    else:                       # 1080x1080 window, 1:1, inside the ice frame
        x, y = (0, 0) if src == (1080, 1080) else shot["crop"]
        need, f = (x + 1080, y + 1080), f"crop=1080:1080:{x}:{y},pad=1080:1920:0:420"
    if kind == "native" and src != need or w < need[0] or h < need[1]:
        sys.exit(f"{shot['id']}: capture is {w}x{h}, needs {need[0]}x{need[1]}")
    return f


def measure_audio(start, dur):
    """First loudnorm pass, so the second is one static gain."""
    err = run(["ffmpeg", "-hide_banner", "-nostats", "-ss", start, "-t", dur, "-i", MUSIC,
               "-af", "loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json", "-f", "null", "-"],
              capture_output=True, text=True).stderr
    return json.loads(re.findall(r"\{[^{}]+\}", err)[-1])


def build(name, a):
    v = EDIT["videos"][name]
    total = float(BAR * v["bars"])
    assert sum(s["bars"] for s in v["shots"]) == v["bars"], f"{name}: shots do not fill the bars"
    inputs, chains, clips = [], [], []
    for i, s in enumerate(v["shots"]):
        raw = find_raw(a.raw, s["raw"])
        frames = round(BAR * s["bars"] * a.fps)
        inputs += ["-i", raw]
        chains.append(
            f"[{i}:v]trim=start={s['in']},setpts=PTS-STARTPTS,fps={a.fps},"
            f"{frame_filter(s, probe_size(raw))},"
            f"trim=end_frame={frames},setpts=PTS-STARTPTS,setsar=1,format=rgb24[c{i}]")
        clips.append(f"[c{i}]")
    n = len(clips)
    chains.append(f"{''.join(clips)}concat=n={n}:v=1:a=0[v0]")

    # overlays: (png, start, end) in seconds, half a frame early to land on it
    half, layers, bar = 0.5 / a.fps, [], 0
    for s in v["shots"]:
        t0, t1 = BAR * bar, BAR * (bar + s["bars"])
        if s["frame"] == "stack":
            layers.append((CARDS / "frame-stack.png", t0, t1))
        for j, line in enumerate(s["lines"]):
            layers.append((CARDS / f"{s['id']}-{j + 1}.png", t0 + BAR * line[1] + BEAT * line[2], t1))
        bar += s["bars"]
    layers.append((CARDS / f"watermark-{name}.png", Fraction(0), BAR * v["bars"] + 1))
    for k, (png, t0, t1) in enumerate(layers):
        inputs += ["-i", png]
        chains.append(f"[v{k}][{n + k}:v]overlay=format=rgb:enable="
                      f"'gte(t,{float(t0) - half:.4f})*lt(t,{float(t1) - half:.4f})'[v{k + 1}]")
    chains.append(f"[v{len(layers)}]scale=out_color_matrix=bt709:out_range=tv,format=yuv420p[vout]")

    m = measure_audio(v["music_start"], total)
    audio = n + len(layers)
    inputs += ["-ss", v["music_start"], "-t", f"{total:.4f}", "-i", MUSIC]
    chains.append(
        f"[{audio}:a]loudnorm=I=-14:TP=-1.5:LRA=11:linear=true:measured_I={m['input_i']}:"
        f"measured_TP={m['input_tp']}:measured_LRA={m['input_lra']}:"
        f"measured_thresh={m['input_thresh']}:offset={m['target_offset']},"
        f"aresample=48000,afade=t=in:d=0.02,afade=t=out:st={total - .9:.3f}:d=0.9[aout]")

    out = a.out / v["out"]
    cmd = ["ffmpeg", "-y", "-hide_banner", "-loglevel", "warning", *inputs,
           "-filter_complex", ";".join(chains), "-map", "[vout]", "-map", "[aout]",
           "-t", f"{total:.4f}", "-c:v", "libx264", "-preset", "slow", "-crf", a.crf,
           "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
           "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart",
           "-metadata", f"comment={'PLACEHOLDER, no gameplay' if is_placeholder(a.raw) else 'draft'}", out]
    if a.show:
        print(shlex.join(str(c) for c in cmd))
        return
    a.out.mkdir(parents=True, exist_ok=True)
    run(cmd)
    print(out)


def sheet(a):
    """One frame per shot, with all its text on screen, on a single PNG."""
    font = ImageFont.truetype(str(ROOT / "BigBlueTerm437.ttf"), 24)
    void, frost, mid = "#211C2E", "#8CFBFF", "#0773B3"
    im = Image.new("RGB", (1920, 1700), void)
    d = ImageDraw.Draw(im)
    d.fontmode = "1"
    y = 24
    if is_placeholder(a.raw):
        d.text((24, y), "PLACEHOLDER CLIPS. NO GAMEPLAY. LAYOUT TEST ONLY.", font=font, fill="#FFD700")
        y += 44
    for name, (w, h), cols in (("trailer", (456, 256), 4), ("short", (292, 519), 6)):
        v = EDIT["videos"][name]
        video = a.out / v["out"]
        if not video.exists():
            sys.exit(f"cut it first: {video}")
        d.text((24, y), f"{v['out']}  {v['size'][0]}x{v['size'][1]}  {float(BAR * v['bars']):.1f} s",
               font=font, fill=frost)
        y += 36
        bar = 0
        with tempfile.TemporaryDirectory() as tmp:
            for i, s in enumerate(v["shots"]):
                bar += s["bars"]
                t = float(BAR * bar) - 0.2
                png = Path(tmp) / f"{i}.png"
                run(["ffmpeg", "-y", "-loglevel", "error", "-ss", f"{t:.3f}", "-i", video,
                     "-frames:v", "1", png])
                x, yy = 24 + (i % cols) * (w + 16), y + (i // cols) * (h + 44)
                im.paste(Image.open(png).convert("RGB").resize((w, h), Image.LANCZOS), (x, yy))
                d.rectangle([x - 2, yy - 2, x + w + 1, yy + h + 1], outline=mid, width=2)
                d.text((x, yy + h + 8), f"{s['id']} {t:.1f}s {s['raw']}", font=font, fill=frost)
            y += ((len(v["shots"]) - 1) // cols + 1) * (h + 44) + 16
    im = im.crop((0, 0, 1920, y))
    im.save(a.out / "contact-sheet.png", optimize=True)
    print(a.out / "contact-sheet.png")


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("what", nargs="+", choices=["short", "trailer", "sheet"])
    p.add_argument("--raw", type=Path, default=PROMO / "raw")
    p.add_argument("--out", type=Path, default=PROMO)
    p.add_argument("--fps", type=int, default=30, help="30 for drafts; 60 only after approval")
    p.add_argument("--crf", default="18")
    p.add_argument("--print", dest="show", action="store_true", help="print the ffmpeg command only")
    a = p.parse_args()
    if is_placeholder(a.raw) and PROMO in (a.out.resolve(), *a.out.resolve().parents):
        sys.exit("placeholder clips must not be cut into promo/: pass --out")
    for w in a.what:
        sheet(a) if w == "sheet" else build(w, a)


if __name__ == "__main__":
    main()
