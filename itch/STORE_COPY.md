# THORN: itch.io store copy

Paste each block into the matching field on the itch.io edit page.

## Title

THORN

## Short description

Climb the ice. Answer to keep climbing.

## Description

A tower of ice. One climber. Your own study deck.

Every step costs Energy. Falling is free.
When the bar runs low, stop and answer a card.
A right answer refills it.
A missed card slips under and returns sooner.

- **Summit:** reach 300 m. The clock is the score.
- **Time Attack:** 5, 10, or 15 minutes. Climb as high as you can.
- **Endless:** no clock. Climb until you quit.

Bring a deck of your own, or start with one of the examples.
Every tower has a number, its Current. Enter it to climb the same one again.

Plays in the browser, with keyboard or touch.

## Controls

**Climb**

| Input | Action |
|---|---|
| A / D or Left / Right | Move |
| Space, W, or Up | Jump. Press again in the air to double jump. |
| Q | Open or close the quiz. The climb pauses. |
| Esc | Pause |

**Quiz**

| Input | Action |
|---|---|
| 1 to 4, or click | Choose an answer |
| Enter | Submit a typed answer |
| E | Read the explanation after a miss |
| Space, Enter, or click | Next card |
| X, Q, or Esc | Close |

**Hub**

| Input | Action |
|---|---|
| A / D or Left / Right | Walk |
| J / L | Choose a bell: a mode, Decks, or Roster |
| K | Strike the bell |
| E | Use what is in front of you |
| Jump into the rift | Start the climb |

**Touch:** use the pads on the screen. Tap the **?** button to open a card, and tap an answer to choose it. The pause button sits below it.

## Import a deck

1. Open **Decks** from the title menu or its bell, and choose **Load new deck**.
2. Pick a file, drop one on the window, or paste your questions.
3. Press **Load**. Wait for **DECK LOADED**.
4. Press **Play**.

Files: `.txt`, `.csv`, `.tsv`, `.xml`. Save them as UTF-8.

A `.txt` deck looks like this. Leave a blank line between questions.

```
# title: First deck

Q: What is the capital of Norway?
* Oslo
- Bergen
- Tromso
- Trondheim
E: Oslo sits at the head of the Oslofjord.

Q: What is the boiling point of water at sea level, in Celsius? (type it)
= 100 | one hundred

Frozen water :: Ice
```

| Line | Meaning |
|---|---|
| `Q:` | Question |
| `*` | Right answer |
| `-` | Wrong answer |
| `=` | Typed answer. Separate accepted spellings with a vertical bar. |
| `E:` | Explanation, shown after a miss |
| `question :: answer` | One-line card, with no `Q:` in front |

For `.csv` and `.tsv`, put the term in the first column and the definition in the second. Quizlet exports work.

Decks and progress are saved in the browser you play in. Clearing its site data erases them.

## Credits

BigBlue Terminal font by VileR (int10h.org), Nerd Fonts build, CC BY-SA 4.0.

---

## Upload settings (not for the page)

- Kind of project: HTML
- Upload: `thorn-itch.zip`, with "This file will be played in the browser" checked
- Embed in page, 960 x 540, with the fullscreen button on
- Mobile friendly: on
- Cover image: `cover.png`, 630 x 500
- Screenshots: `screenshot-1.png` to `screenshot-4.png` (title, hub, climb, quiz), taken on a phone
