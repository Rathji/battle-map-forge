# battle-map-forge: Claude operating notes

Offline battle map for one dungeon master: tokens, walls, doors, fog of war, map building, measuring and a second-window player display. Runs in the browser with no server.

| Field | Value |
|---|---|
| Stack | Plain HTML, CSS and JavaScript. No build step and no dependencies. |
| Created | 2026-12-25, split from a larger tools repository |

## Current state

Working app. Saved tables, board resize, measure mode, player display, doors, sight-blocking objects, undo, multi-select with saved groups, and offline install are all in. Update this section at the end of each session.

## Build and test

Nothing to build. Open `index.html`, or serve the folder with `python -m http.server 8765` to exercise the service worker and install.

The app has no test suite in this repo yet. Check a change by hand on a desktop window and a phone-sized window.

## Product rules

- One user, the dungeon master, on one device. No accounts, rooms, invite links, chat or cloud sync.
- The app sends nothing anywhere. The service worker fetches only the app's own files.
- No sound or music.
- It must keep working from `file://` with no server.

## Working rules

- Work on a branch and merge through a pull request.
- Merges use merge commits. Squash and rebase merges are turned off.
- The plan lives in `NEXT-STEPS.md`. Longer notes and decisions go in `docs/`.
- Never commit secrets. `.gitignore` blocks `.env`, `*.local.*`, `*.pfx` and `*.pem`.
- Data read from a save, a scene file or localStorage is checked before use. Keep that when adding fields.
