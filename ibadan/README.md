# Build, Play, Sync — DevFest Ibadan 2026

The live session portal: the projector runs `stage.html` (no slides) and the audience's phones run `index.html`. One Apps Script web app plus one Google Sheet power everything.

| File | What it is |
| --- | --- |
| `stage.html` | Presenter walkthrough, steps 0–10. Arrow keys / clicker to move. |
| `index.html` | Phone app. Follows the stage automatically. |
| `games/*.html` | Backup Round 2 games (typing, runner, word, trivia), also the reference answers for Assignment 2. |
| `apps-script/Code.gs` | The whole backend. |
| `config.js` | The only file you edit: URLs. |
| `content.js` | Code snippets, quiz, ecosystem cards, Gemini prompts. |
| `assets/join-qr.svg` | QR for `https://geektutor.github.io/experiments/ibadan/`. |

## Setup (15 minutes)

1. **Sheet + script:** new Google Sheet → Extensions → Apps Script → paste `apps-script/Code.gs`. Run `setup` once and authorize (Sheets, Slides and Drive: Slides makes the champion's certificate). Copy the **ADMIN KEY** from the execution log.
2. **Deploy:** Deploy → New deployment → Web app → Execute as **Me**, Who has access **Anyone** → copy the `/exec` URL.
3. **Config:** paste the URL into `SCRIPT_URL` in `config.js`. Optionally add the Sheet link (`SHEET_URL`) and a `.../copy` link (`TEMPLATE_COPY_URL`) for the take-home.
4. **Host:** copy this folder to `experiments/ibadan/` in the `geektutor.github.io` repo and push. If you use another path, regenerate the QR (any QR generator) and update `JOIN_URL`.
5. **Stage:** open `https://geektutor.github.io/experiments/ibadan/stage.html?key=YOUR_ADMIN_KEY` on the projector laptop. Press **F** for fullscreen.

## Rehearse without a backend

Open `stage.html?mock=1` and `index.html?mock=1` in two tabs of the same browser. Everything syncs through local storage, so you can click through the whole talk offline. A yellow **REHEARSAL MODE** tag shows when mock is on.

## Presenter keys

- **→ / Space / PageDown**: next step. **←**: previous.
- **↑ ↓**: move the highlighted code line (steps 4 and 6). Phones follow.
- **R**: reveal the quiz answer (step 5). **F**: fullscreen.
- Move the mouse to the bottom edge for Prev/Next and **Reset session** (wipes scores, players and votes).

## What's new for Ibadan

- **Odd One Out** replaces Stroop: find the different food emoji in a grid that grows from 3×3 to 5×5.
- **Teams:** Team Amala vs Team Iyan.
- **The remote control is the real Sheet:** step 6 buttons write to the Config tab, and editing `timer`, `chaos` or `lookalike` in the Sheet itself changes every phone within about 5 seconds. Put `SHEET_URL` in `config.js` to get an "Open the Config tab" button.
- **Finale (step 8):** phones vote Tug of war / Tap the Amala / Both. You press a Start button; every phone counts down 20 seconds (synced to the server clock), then plays for 30 seconds. Run both one after the other if the room picks "Both".
- **Certificate (step 9):** press Generate and Apps Script creates a Google Slides certificate for the #1 player, shares it by link, and shows a QR. The winner's phone gets an "Open my certificate" button.

## Step 7 (Gemini) on the day

1. The room votes. The prompt for the leading game fills in automatically, with your real `SCRIPT_URL`.
2. Copy prompt → Open Gemini (Canvas) → paste → let it write the game.
3. Copy Gemini's HTML into **Push to every phone** → **Push Gemini's game**.
4. If it's broken or slow, press the matching **Backup** button. The tested version goes live instantly.

## Load notes (500 phones)

- Phones check the current step every 8s (5s on code and remote-control steps) with jitter, and back off on errors. The stage polls faster.
- All reads are served from `CacheService`, and one execution rebuilds a stale value under a lock. Writes are `appendRow`, which is safe under concurrency. Pings are batched per phone and counted in sharded cache counters.
- Before the talk, run `resetForTalk` (or use Reset session), then load-test with as many devices as you can.
