# battle-map-forge: Claude operating notes

Offline battle map for one dungeon master: tokens, walls, doors, fog of war, map building, measuring and a second-window player display. Runs in the browser with no server.

| Field | Value |
|---|---|
| Stack | Plain HTML, CSS and JavaScript. No build step and no dependencies. The optional server is one Node file with no dependencies. |
| Created | 2026-12-25, split from a larger tools repository |
| Live page | https://rathji.github.io/battle-map-forge/ (GitHub Pages, `main`, repository root) |

## Current state

Working app, public, and published on GitHub Pages. Saved tables, board resize, measure mode, player display, doors, sight-blocking objects, undo, multi-select with saved groups, and offline install are all in. Every push to `main` republishes the live page, including everything under `tests/` and `docs/`. Update this section at the end of each session.

Storage has two modes since 2026-12-25. With no server, tables stay in the browser (`B.dbLocal` in `js/store.js`). Served by `server/server.js`, tables and object groups are files on the server, and a display on another device follows the table through `api/display/events`. The server marks its page with `<meta name="bmf-server">`, and `B.net.on` reads that tag. `docs/server.md` is the user guide.

Known gaps: a table open on two devices does not update live on the other one. The server speaks plain HTTP.

Known gap: on the player display, fog uses every token's sight, so a monster token reveals its surroundings.

## Build and test

Nothing to build. Open `index.html`, or serve the folder with `python -m http.server 8765` to exercise the service worker and install.

Run every browser check with `node tests/run.mjs`. It needs Node 22.2 or later and Chrome. It serves the repository on port 8799, drives headless Chrome through eleven suites and prints one total. The count on 2026-12-26 was 745 passed, 0 failed. The `server` suite starts its own servers on free ports with temporary data folders.

Start the server by hand with `node server/server.js`, then open `http://localhost:8777/`. Run one suite with `node tests/run.mjs doors-undo`. Set `CHROME_PATH` when Chrome is not in its default Windows folder, and `BMF_PORT` to change the port.

Add checks to the suite that covers the area, or add a suite and list it in `tests/run.mjs`.

## Product rules

- One user, the dungeon master. No accounts, rooms, invite links or chat, and players never control anything. The owner reversed the earlier one-device and no-server rules on 2026-12-25.
- With no server the app sends nothing anywhere. With a server it talks only to the address that served the page, under `api/`.
- The server is optional. Every feature except shared tables and the network display must work without it.
- The server has no dependencies, listens on this computer only by default, and refuses a network address with no password.
- The network display receives what players may see. Hit points, notes and the log never leave the table window.
- No sound or music.
- It must keep working from `file://` with no server.
- The repository is public. Keep names, email addresses, local paths and keys out of every file and commit message.
- Monster text in the repository comes only from SRD 5.1 and SRD 5.2 (CC BY 4.0), through `node tools/build-srd.mjs <dnd5e checkout>`. That script writes `js/srd51.js` and `js/srd52.js`; never edit them by hand. Rulebook text, a user's imported stat blocks and third-party token art never enter the repository, tests included. Tests use invented creatures.
- `sw.js` lists the app's files in `FILES`. Add a new app file there, and raise `CACHE` when a stored copy must be dropped.

## Working rules

- Work on a branch and merge through a pull request.
- Merges use merge commits. Squash and rebase merges are turned off.
- The plan lives in `NEXT-STEPS.md`. Longer notes and decisions go in `docs/`.
- Never commit secrets. `.gitignore` blocks `.env`, `*.local.*`, `*.pfx` and `*.pem`.
- Data read from a save, a scene file or localStorage is checked before use. Keep that when adding fields.
