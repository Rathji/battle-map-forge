# battle-map-forge

Offline battle map for one dungeon master: tokens, walls, doors, fog of war, map building, measuring and a second-window player display. Runs in the browser with no server.

## Getting started

Use it at https://rathji.github.io/battle-map-forge/ or run it from a copy of this repository.

Open `index.html` in Chrome, Edge, Firefox or Safari. There is nothing to build and nothing to install.

Install and offline caching need a web address. Serve the folder from any static host, or run a local server:

```
python -m http.server 8765
```

Then open `http://localhost:8765/index.html`.

## What it does

- Tokens from a built-in library or a pasted list, with initiative tracking.
- Walls, doors that open and close, and fog of war with a Player View.
- A second window for a TV or projector that shows what players see.
- Map building with 13 ground tiles, 50 objects and imported images.
- A ruler and circle, cone, line and cube templates at 5 feet per cell.
- Saved tables on the device, with undo and redo.
- Scene import and export: native JSON, Universal VTT, Foundry VTT and PNG.

Opened from a file or a plain web host, the app keeps everything in the browser and sends nothing anywhere.

## Optional server

`node server/server.js` serves the app at `http://localhost:8777/` and keeps the saved tables as files. Every device that opens the server then sees the same tables, and a television or tablet can show a read-only player display. The server has no dependencies and sends nothing to any other machine. `docs/server.md` covers a home network, the password, Docker and the limits.

## Layout

| Path | Holds |
|---|---|
| `index.html` | The page and its dialogs |
| `css/style.css` | All styles |
| `js/data.js` | Shared helpers, portraits and the token library |
| `js/maps.js` | The five built-in maps |
| `js/kit.js` | Ground tiles and objects for map building |
| `js/io.js` | Scene file import and export |
| `js/store.js` | Saved tables, in the browser or on the server |
| `js/theme.js` | Appearance: themes, colours, campaign title and banner image |
| `js/journal.js` | Session notes: a dated journal for the whole campaign |
| `js/monsters.js` | The monster library, your own stat blocks and pictures, and the token sheet |
| `js/media.js` | The media library, and the picture or video shown to the players over the map |
| `js/srd51.js`, `js/srd52.js` | The built-in monsters for the 2014 and the 2024 rules, built by `tools/build-srd.mjs` |
| `tools/` | The script that builds the monster lists, and its YAML reader |
| `js/app.js` | Table state, rendering, input and panels |
| `sw.js`, `manifest.webmanifest`, `icons/` | Offline caching and install |
| `server/server.js` | The optional server: saved tables as files and the network player display |
| `Dockerfile` | A container image for the server |
| `tests/` | Headless Chrome checks. Run them with `node tests/run.mjs` |
| `docs/` | Design notes and decisions |
| `NEXT-STEPS.md` | The current plan |
| `CLAUDE.md` | Operating notes for Claude Code sessions |

## Licence

The app is MIT licensed. See `LICENSE`.

The built-in monster lists in `js/srd51.js` and `js/srd52.js` are a different work under a different licence:

- This work includes material taken from the System Reference Document 5.1 ("SRD 5.1") by Wizards of the Coast LLC and available at https://dnd.wizards.com/resources/systems-reference-document. The SRD 5.1 is licensed under the Creative Commons Attribution 4.0 International License available at https://creativecommons.org/licenses/by/4.0/legalcode.
- This work includes material from the System Reference Document 5.2 ("SRD 5.2") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.

The lists were converted from the SRD data in the Foundry Virtual Tabletop dnd5e system. The conversion computes attack bonuses, damage and save DCs from each monster's abilities, so a number may differ from the printed document. Battle-Map-Forge is not affiliated with, endorsed or sponsored by Wizards of the Coast.
