# Next steps

Updated 2026-12-26.

1. Add a per-token switch that hides a token and its sight from the player display. Today fog on the display uses every token's sight, so a monster reveals its surroundings.
2. Add token light radius and darkvision, freehand drawing and condition markers.
3. Try install and offline use on a real phone from the live page, and fix what that shows. Only headless Chrome has checked them so far.

4. Make a table open on two devices update live on the other one. Today the second save is refused and the app asks which copy to keep.
5. Try the server on a real home network with a phone and a television. The Docker image was built and run on a Linux Docker host on 2026-12-25: 24 API checks passed and saved tables survived a rebuild. No browser, phone or television has used it yet.
6. Let the server use a Let's Encrypt certificate. Plan: `--cert` and `--key` options for HTTPS, a reload when a renewal replaces the files, and a plain HTTP port that redirects to HTTPS and serves the `/.well-known/acme-challenge/` files certbot writes. Add a `docs/server.md` section for certbot and for a reverse proxy such as Caddy. Today the server speaks plain HTTP only.

Done on 2026-12-25: the optional server (`server/server.js`, `docs/server.md`).

Done on 2026-12-25: GitHub Pages is on at https://rathji.github.io/battle-map-forge/ and the browser checks moved into `tests/`.
7. Interface upgrade, in four batches chosen by the owner on 2026-12-26. Batch 1 (themes, colours, campaign title, banner) is built. Still to build:
   - Batch 2: a dungeon master dashboard in place of the start screen, and session notes.
   - Batch 3: custom images for player and monster tokens, stat blocks, and a built-in monster library from SRD 5.1 and SRD 5.2 (CC BY 4.0, with the credit line) with a switch between them. An import reads the owner's own stat blocks into the server's data folder. Rulebook text and the Foundry token art never enter this repository.
   - Batch 4: a media library with party photos and video, and scene and boss images. Images work in both storage modes. Video needs the server. Limits: 500 MB per file and 20 GB in total, both server options. A scene image shows on the player display as a full-screen reveal over the map until the dungeon master hides it.
