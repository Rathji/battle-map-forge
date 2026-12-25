# battle-map-forge: Claude operating notes

Offline battle map for one dungeon master: tokens, walls, doors, fog of war, map building, measuring and a second-window player display. Runs in the browser with no server.

| Field | Value |
|---|---|
| Stack | Plain HTML, CSS and JavaScript. No build step and no dependencies. |
| Created | 2026-12-25, split from a larger tools repository |
| Live page | https://rathji.github.io/battle-map-forge/ (GitHub Pages, `main`, repository root) |

## Current state

Working app, public, and published on GitHub Pages. Saved tables, board resize, measure mode, player display, doors, sight-blocking objects, undo, multi-select with saved groups, and offline install are all in. Every push to `main` republishes the live page, including everything under `tests/` and `docs/`. Update this section at the end of each session.

Known gap: on the player display, fog uses every token's sight, so a monster token reveals its surroundings.

## Build and test

Nothing to build. Open `index.html`, or serve the folder with `python -m http.server 8765` to exercise the service worker and install.

Run every browser check with `node tests/run.mjs`. It needs Node 22 or later and Chrome. It serves the repository on port 8799, drives headless Chrome through six suites and prints one total. The count on 2026-12-25 was 348 passed, 0 failed. Run one suite with `node tests/run.mjs doors-undo`. Set `CHROME_PATH` when Chrome is not in its default Windows folder, and `BMF_PORT` to change the port.

Add checks to the suite that covers the area, or add a suite and list it in `tests/run.mjs`.

## Product rules

- One user, the dungeon master, on one device. No accounts, rooms, invite links, chat or cloud sync.
- The app sends nothing anywhere. The service worker fetches only the app's own files.
- No sound or music.
- It must keep working from `file://` with no server.
- The repository is public. Keep names, email addresses, local paths and keys out of every file and commit message.
- `sw.js` lists the app's files in `FILES`. Add a new app file there, and raise `CACHE` when a stored copy must be dropped.

## Working rules

- Work on a branch and merge through a pull request.
- Merges use merge commits. Squash and rebase merges are turned off.
- The plan lives in `NEXT-STEPS.md`. Longer notes and decisions go in `docs/`.
- Never commit secrets. `.gitignore` blocks `.env`, `*.local.*`, `*.pfx` and `*.pem`.
- Data read from a save, a scene file or localStorage is checked before use. Keep that when adding fields.
