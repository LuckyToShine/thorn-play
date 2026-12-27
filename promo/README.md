# THORN promo kit

- `EDIT_PLAN.md`: shot lists, copy and what each capture must show.
- `edit.json`: the same plan, as the scripts read it. Edit this one.
- `cards/`: overlays, the 9:16 frame and two title cards, made by `scripts/cards.py`.
- `capture/`: records https://thorn.qd.je with Playwright. `shots.json` holds the keys.
- `scripts/cut.py`: both cuts and the contact sheet, with FFmpeg.
- `scripts/check.py`: size, length, sound, safe zone, palette, protected files.
- `scripts/placeholder.py`: labelled stand-in clips to test the cuts.

`raw/` is ignored by git. Nothing here changes the game.

## 1. Capture

`capture.mjs` needs Node, Playwright and a Chromium with a real GPU. On NixOS,
from the repo folder:

```sh
nix-shell -p nodejs chromium ffmpeg "python3.withPackages (p: [ p.pillow ])"
npm install --no-save --prefix promo/capture playwright-core
node promo/capture/capture.mjs --chrome "$(command -v chromium)" --profile promo/raw/profile
```

If a scripted shot goes to the wrong place, fix its steps in `shots.json`, or
play it yourself. F9 starts and stops the recording:

```sh
node promo/capture/capture.mjs --chrome "$(command -v chromium)" --profile promo/raw/profile --manual climb_high
```

It opens the live site only, and stops on any certificate or network error.

## 2. Cut and check

```sh
python3 promo/scripts/cut.py short trailer sheet
python3 promo/scripts/check.py
```

Then stop: the contact sheet waits for review before any final export.
