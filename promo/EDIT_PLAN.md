# THORN promo: edit plan

Two drafts, one source of truth: `edit.json` holds every shot, line and time.
Status: overlays, scripts and timings are ready. No gameplay is in here yet.
It is recorded from https://thorn.qd.je only.

Music: `music/RestYouSingingGiant.mp3`, 108 BPM. One bar is 3 beats, 1.667 s,
exactly 50 frames at 30 fps. Every cut lands on a bar and every line of text
on a beat.

## Short: `thorn-short-draft.mp4`

1080x1920, 30 fps, 10 bars, 16.67 s. Song from 1:54.27, on the hit after its
short stop, so the first frame has sound and movement.

| Shot | Time | Capture | Framing | Text |
|---|---|---|---|---|
| S1 | 0.00 to 3.33 | `climb_low` | full | THIS TOWER / RUNS ON / FLASHCARDS. |
| S2 | 3.33 to 6.67 | `quiz` | window | ANSWER. / CLIMB ON. |
| S3 | 6.67 to 8.33 | `climb_high` | full | 300 METERS. / STRAIGHT UP. |
| S4 | 8.33 to 11.67 | `hub` | full | RING A BELL. / GO UP. |
| S5 | 11.67 to 13.33 | `settings` | window | CHECKPOINTS. / OR NO MERCY. |
| S6 | 13.33 to 16.67 | `title` | full | THORN / PLAY FREE. / thorn.qd.je |

- The hook is S1: the climb is moving on frame 1 and the line is complete at 1.1 s.
- Text stays inside x 90 to 910, y 220 to 1500.
- It ends on the live title screen, not on a black card.

## Trailer: `thorn-trailer-draft.mp4`

1920x1080, 30 fps, 15 bars, 25.00 s. Song from 0:27.63: it swells under the
title and hits on the cut to the hub.

| Shot | Time | Capture | Text |
|---|---|---|---|
| T1 | 0.00 to 3.33 | `title` | STUDY. / CLIMB. |
| T2 | 3.33 to 6.67 | `hub` | RING A BELL. / PICK YOUR CLIMB. |
| T3 | 6.67 to 11.67 | `climb_low` | EVERY METER / COSTS ENERGY. |
| T4 | 11.67 to 15.00 | `quiz` | ANSWER A CARD. / GET IT BACK. |
| T5 | 15.00 to 18.33 | `climb_high` | 300 METERS. / STRAIGHT UP. |
| T6 | 18.33 to 20.00 | `settings` | CHECKPOINTS. / OR NO MERCY. |
| T7 | 20.00 to 25.00 | `title` | BRING YOUR OWN DECK. / PLAY FREE IN YOUR BROWSER. / thorn.qd.je |

## Captures

All at 1920x1080, 4x the game's 480x270 grid.

| File in `raw/` | Needs at least | What must be on screen |
|---|---|---|
| `title` | 9.5 s | The title screen, untouched, fog drifting |
| `hub` | 4 s | Yeti walks, one bell is struck |
| `climb_low` | 5.5 s | Clean jumps from the first second, Energy bar going down |
| `climb_high` | 4 s | The highest climb we can get, for the colder walls |
| `quiz` | 4 s | A question, then a right answer |
| `settings` | 2.5 s | The Settings terminal, still |

Screenshots in `screenshots/`: title, Singing Berg, tower climb, quiz,
Settings terminal. PNG, no overlays.

## Framing for 9:16

Whole-number scaling only, so pixels stay square.

- **full**: 540x960 of the capture, doubled.
- **window**: 1080x1080 of the capture at 1:1, inside an ice frame. For screens
  with text that must stay readable.

## Settle when the footage exists

- `crop` for each short shot, so Yeti and the panels are centred.
- `in` for each shot, the second where the good moment starts.
- `at` for each trailer line, so text never covers the HUD or the quiz panel.

## Rules kept

- Locked palette plus gold for the address. Text in BigBlueTerm437, 1-bit.
- `@bravo.skill` at bottom centre, opacity 0.25, no box. In the short it sits
  just above y 1500, because the apps cover what is below.
- No plants, leaves or fire. No line about the Berg's story.
- 60 fps high-bitrate exports only after Erick approves the contact sheet.
