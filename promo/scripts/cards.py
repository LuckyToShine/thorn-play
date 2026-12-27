#!/usr/bin/env python3
"""Draw every promo overlay and title card from edit.json.

Everything is drawn on a small pixel grid and enlarged with nearest-neighbour,
so one art pixel is always 4 screen pixels (the game's own 480x270 grid at
1080p). Text is BigBlueTerm437 at its native 12 px, 1-bit; one font pixel is a
whole number of art pixels, and its outline is one art pixel.

    python3 promo/scripts/cards.py            # writes promo/cards/
"""
import json
import random
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[2]
PROMO = ROOT / "promo"
CARDS = PROMO / "cards"
EDIT = json.loads((PROMO / "edit.json").read_text())


def rgb(h):
    return tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))


VOID, SHADOW, MID, BRIGHT, HI, SPARK = map(rgb, (
    "#211C2E", "#0F3A73", "#0773B3", "#09B0E0", "#24E1FF", "#8CFBFF"))
OUTLINE, GOLD = rgb("#161221"), rgb("#FFD700")

FONT = ImageFont.truetype(str(ROOT / "BigBlueTerm437.ttf"), 12)
CELL_W, CELL_H = 8, 12   # native glyph cell
ART = 4                  # screen pixels per art pixel
TEXT, BIG = 2, 4         # art pixels per font pixel


def mask(text):
    im = Image.new("1", (CELL_W * len(text), CELL_H), 0)
    d = ImageDraw.Draw(im)
    d.fontmode = "1"
    d.text((0, 0), text, font=FONT, fill=1)
    return im


def text_art(text, k=TEXT, colour=None):
    """One line: ice ramp, hard cold shadow, one-pixel void outline."""
    m = scale(mask(text), k)
    w, h = m.size
    im = Image.new("RGBA", (w + 2, h + k + 2))
    src, dst = m.load(), im.load()
    on = [(x, y) for y in range(h) for x in range(w) if src[x, y]]
    body = on + [(x, y + i) for x, y in on for i in range(1, k + 1)]
    for x, y in body:
        for dx in range(3):
            for dy in range(3):
                dst[x + dx, y + dy] = OUTLINE + (255,)
    for x, y in body:
        dst[x + 1, y + 1] = SHADOW + (255,)
    for x, y in on:
        row = y // k
        ramp = colour or (SPARK if row < 5 else HI if row < 8 else BRIGHT)
        dst[x + 1, y + 1] = ramp + (255,)
    return im


def scale(im, k):
    return im.resize((im.width * k, im.height * k), Image.NEAREST)


# ---------- ice ----------

def jag(rng, a, b, amp):
    """Broken line from a to b: midpoint displacement in whole pixels."""
    if abs(a[0] - b[0]) + abs(a[1] - b[1]) < 7 or a[1] == b[1]:
        return [a, b]
    m = ((a[0] + b[0]) / 2 + rng.uniform(-amp, amp), (a[1] + b[1]) / 2 + rng.uniform(-amp, amp))
    return jag(rng, a, m, amp * .72)[:-1] + jag(rng, m, b, amp * .72)


class Facets:
    """Polygons whose shared edges get the same jagged line, so no gaps show."""

    def __init__(self, im, seed, amp):
        self.d, self.seed, self.amp, self.edges = ImageDraw.Draw(im), seed, amp, {}

    def edge(self, a, b):
        key = (min(a, b), max(a, b))
        if key not in self.edges:
            self.edges[key] = jag(random.Random(f"{self.seed}{key}"), key[0], key[1], self.amp)
        e = self.edges[key]
        return e if a == key[0] else e[::-1]

    def poly(self, pts, colour):
        out = []
        for a, b in zip(pts, pts[1:] + pts[:1]):
            out += self.edge(a, b)[:-1]
        self.d.polygon([(round(x), round(y)) for x, y in out], fill=colour)

    def line(self, a, b, colour):
        self.d.line([(round(x), round(y)) for x, y in self.edge(a, b)], fill=colour)


def berg(im, cx, base, s, seed=7):
    """An uneven berg: long lit slope on the left, short steep dark side."""
    f = Facets(im, seed, 2.2 * s)

    def p(x, y):
        return (cx + x * s, base - y * s)
    A, B, C = p(-104, 0), p(-84, 24), p(-50, 33)
    D, E, F = p(-24, 84), p(4, 130), p(20, 121)
    G, H, I = p(42, 60), p(66, 46), p(86, 0)
    J, K, L = p(-16, 40), p(12, 64), p(-34, 0)
    M, N = p(20, 0), p(32, 30)
    O, P, Q = p(-6, 88), p(-62, 0), p(56, 0)
    f.poly([A, B, C, P], MID)
    f.poly([C, D, J, L, P], BRIGHT)
    f.poly([D, E, O, J], HI)
    f.poly([E, K, J, O], BRIGHT)
    f.poly([E, F, G, K], MID)
    f.poly([J, K, N, M, L], MID)
    f.poly([K, G, N], SHADOW)
    f.poly([G, H, Q, M, N], SHADOW)
    f.poly([H, I, Q], MID)
    for a, b in ((A, B), (B, C), (C, D), (D, E)):   # rim light only on lit edges
        f.line(a, b, SPARK)
    f.line(E, F, HI)
    f.line(E, O, SPARK)
    f.line(G, H, MID)
    for a, b in ((J, L), (C, P)):                   # cracks run down from the joints
        f.line(a, b, SHADOW)
    f.line(p(-4, 22), p(4, 6), SHADOW)
    f.line(p(4, 6), p(0, 0), SHADOW)
    f.line(p(20, 96), p(27, 78), SHADOW)
    f.line(p(-40, 46), p(-34, 30), MID)
    f.line(p(48, 40), p(44, 20), MID)
    f.poly([p(-28, 58), p(-15, 62), p(-20, 55)], SPARK)   # a snow ledge
    f.poly([p(-60, 0), p(-52, 9), p(-40, 7), p(-34, 0)], HI)
    f.poly([p(20, 0), p(27, 11), p(40, 8), p(46, 0)], MID)


def ridge(im, base, height, seed, colour):
    rng = random.Random(seed)
    pts, x = [], -20
    while x < im.width + 40:
        pts.append((x, base - rng.uniform(.25, 1) * height))
        x += rng.randint(26, 58)
    line = []
    for a, b in zip(pts, pts[1:]):
        line += jag(rng, a, b, 5)[:-1]
    ImageDraw.Draw(im).polygon(
        [(-20, base)] + [(round(a), round(b)) for a, b in line] + [(im.width + 40, base)], fill=colour)


def sea(im, top, cx, half):
    """Still black water: a few broken foam lines and a short cold reflection."""
    d, rng = ImageDraw.Draw(im), random.Random(11)
    d.rectangle([0, top, im.width, im.height], fill=OUTLINE)
    for i in range(9):
        y = top + 2 + i * 3 + i * i // 5
        if y >= im.height:
            break
        w = half * (1 - i / 11)
        x = cx - w + rng.uniform(0, 10)
        while x < cx + w:
            n = rng.randint(6, 26)
            d.line([(round(x), y), (round(min(x + n, cx + w)), y)], fill=MID if i < 2 else SHADOW)
            x += n + rng.randint(5, 18)
    for _ in range(im.width // 26):
        x, y = rng.randrange(im.width), rng.randrange(top + 8, im.height)
        d.line([(x, y), (x + rng.randint(5, 14), y)], fill=VOID)
    d.line([(cx - half * .98, top), (cx + half * .8, top)], fill=SPARK)
    d.line([(cx - half * .7, top + 1), (cx + half * .5, top + 1)], fill=BRIGHT)


def stars(im, bottom, n, seed, keep_clear=(0, 0, 0, 0)):
    rng, px = random.Random(seed), im.load()
    for i in range(n):
        x, y = rng.randrange(4, im.width - 4), rng.randrange(4, bottom)
        if keep_clear[0] <= x <= keep_clear[2] and keep_clear[1] <= y <= keep_clear[3]:
            continue
        px[x, y] = BRIGHT if i % 4 else SPARK
        if i % 7 == 0:   # a few plus-shaped clusters instead of lone specks
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                px[x + dx, y + dy] = MID
            px[x, y] = SPARK


def scene(w, h, cx, water, s, keep_clear):
    im = Image.new("RGB", (w, h), VOID)
    stars(im, int(water * .7), w * h // 2000, 3, keep_clear)
    ridge(im, water, 46, 21, OUTLINE)
    berg(im, cx, water, s)
    sea(im, water, cx, 104 * s)
    return im


def title_card(size, cx, water, s, rune_at, name_at, name_k, tag):
    """The logo is the author's own file, cropped and enlarged, never redrawn."""
    logo = Image.open(ROOT / "logo.png").convert("RGBA")
    logo = logo.crop(logo.getbbox())
    name, *lines = (t.crop((t.getbbox()[0], 0, *t.size)) for t in
                    [text_art("THORN", name_k)] + [text_art(t) for t in tag])
    clear = (rune_at[0] - 4, rune_at[1] - 4, name_at[0] + name.width + 4, rune_at[1] + logo.height + 4)
    im = scene(size[0] // ART, size[1] // ART, cx, water, s, clear).convert("RGBA")
    im.alpha_composite(logo, rune_at)
    im.alpha_composite(name, name_at)
    y = name_at[1] + name.height + 6
    for t in lines:
        im.alpha_composite(t, (name_at[0], y))
        y += CELL_H * TEXT
    return scale(im, ART).convert("RGB")


def stack_frame():
    """9:16 surround for a 1080x1080 game window at y 420..1500."""
    w, h, top, bot = 270, 480, 105, 375
    im = Image.new("RGBA", (w, h), VOID + (255,))
    stars(im, 40, 14, 5)
    ridge(im, top, 34, 9, OUTLINE + (255,))
    d, rng = ImageDraw.Draw(im), random.Random(4)
    # below: a broken ice shelf, lit from above
    d.rectangle([0, bot, w, h], fill=OUTLINE + (255,))
    f = Facets(im, 5, 2.4)
    xs = [-10, 46, 88, 150, 196, 240, 284]
    lip = [bot + v for v in (5, 9, 4, 8, 5, 11, 6)]
    foot = [bot + v for v in (52, 34, 62, 40, 70, 44, 58)]
    tone = [MID, BRIGHT, MID, SHADOW, MID, SHADOW]
    f.poly([(-10, bot)] + [(284, bot)] + [(284, bot + 14), (-10, bot + 14)], HI + (255,))
    for i in range(6):
        a, b = (xs[i], lip[i]), (xs[i + 1], lip[i + 1])
        c, e = (xs[i + 1], foot[i + 1]), (xs[i], foot[i])
        f.poly([a, b, c, e], tone[i] + (255,))
        f.line(a, b, BRIGHT + (255,))
    for i in range(1, 6):
        f.line((xs[i], lip[i]), (xs[i], foot[i]), SHADOW + (255,))
    for i in range(6):   # foam under the shelf
        x, y = rng.randrange(0, w - 40), bot + 74 + i * 5
        d.line([(x, y), (x + rng.randint(14, 40), y)], fill=SHADOW + (255,))
    # window with a stepped cold rim
    d.rectangle([0, top - 2, w, top - 1], fill=SHADOW + (255,))
    d.rectangle([0, top, w, bot - 1], fill=(0, 0, 0, 0))
    d.rectangle([0, bot, w, bot], fill=SPARK + (255,))
    return scale(im, ART)


def main():
    CARDS.mkdir(parents=True, exist_ok=True)
    for old in CARDS.glob("*.png"):
        old.unlink()
    for name, v in EDIT["videos"].items():
        size = tuple(v["size"])
        for shot in v["shots"]:
            x, y = shot["at"]
            for i, line in enumerate(shot["lines"]):
                style = line[3] if len(line) > 3 else None
                k = BIG if style == "big" else TEXT
                art = scale(text_art(line[0], k, GOLD if style == "gold" else None), ART)
                im = Image.new("RGBA", size)
                im.alpha_composite(art, (x, y))
                im.save(CARDS / f"{shot['id']}-{i + 1}.png", optimize=True)
                y += CELL_H * k * ART
        wm = EDIT["watermark"]
        m = scale(mask(wm["text"]).convert("L"), ART)
        im = Image.new("RGBA", size)
        layer = Image.new("RGBA", m.size, SPARK + (255,))
        layer.putalpha(m.point(lambda a: round(255 * wm["opacity"]) if a else 0))
        im.paste(layer, ((size[0] - m.width) // 2, v["watermark_y"]))
        im.save(CARDS / f"watermark-{name}.png", optimize=True)
    stack_frame().save(CARDS / "frame-stack.png", optimize=True)
    title_card((1920, 1080), 330, 226, 1.3, (30, 42), (104, 62), 4,
               ["STUDY.", "CLIMB."]).save(CARDS / "title-16x9.png", optimize=True)
    title_card((1080, 1920), 140, 372, 1.25, (23, 59), (98, 78), 3,
               ["STUDY.", "CLIMB."]).save(CARDS / "title-9x16.png", optimize=True)
    print(f"{len(list(CARDS.glob('*.png')))} files in {CARDS}")


if __name__ == "__main__":
    main()
