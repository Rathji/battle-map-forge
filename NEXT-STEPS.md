# Next steps

Updated 2026-12-26.

1. Add a per-token switch that hides a token and its sight from the player display. Today fog on the display uses every token's sight, so a monster reveals its surroundings.
2. Add token light radius and darkvision, freehand drawing and condition markers.
3. Try install and offline use on a real phone from the live page, and fix what that shows. Only headless Chrome has checked them so far.

4. Make a table open on two devices update live on the other one. Today the second save is refused and the app asks which copy to keep.
5. Try the server on a real home network with a phone and a television. The Docker image was built and run on a Linux Docker host on 2026-12-25: 24 API checks passed and saved tables survived a rebuild. No browser, phone or television has used it yet.
6. Let the server use a Let's Encrypt certificate. Plan: `--cert` and `--key` options for HTTPS, a reload when a renewal replaces the files, and a plain HTTP port that redirects to HTTPS and serves the `/.well-known/acme-challenge/` files certbot writes. Add a `docs/server.md` section for certbot and for a reverse proxy such as Caddy. Today the server speaks plain HTTP only.
7. Interface upgrade, in four batches chosen by the owner on 2026-12-26. Batch 1 (themes, colours, campaign title, banner), batch 2 (a dashboard start screen and session notes), batch 3 (monster library, stat blocks, token sheet and pictures) and batch 4 (media library, and a picture or video shown to the players over the map) are built. Batch 3 notes: 324 SRD 5.1 and 330 SRD 5.2 monsters ship in `js/`; about 70 attack and damage values were checked against the published documents, including every SRD 5.1 natural weapon for which the source names no ability; the rest of the 654 stat blocks were not read one by one; a stat block import was tested with invented text only, never with a real rulebook export; two devices editing the same stat block keep the later save. Batch 4 notes: images work in both storage modes and video needs the server; the limits are 500 MB per file and 20 GB in total, both server options; video plays muted because sound stays out of the product; the checks used a generated picture and random bytes named as a video, so no real video file, phone, tablet or television has been tried; an upload cut short is sent again from the start; a browser with no server keeps 40 pictures scaled to 1920 pixels.
8. Follow-ups from the interface upgrade, merged on 2026-12-26 as pull requests 6 to 9:
   - Try a real MP4 and a real WebM file in the media library and on the player display. The checks sent random bytes named as MP4, so no video frame, thumbnail or playback has been seen.
   - Review the last commit of pull request 9 (f4b1e38). It changed the order of a media delete, the reload after a reveal mismatch and one test, and merged with all 745 checks passing but without a review round. A review on 2026-12-26, after the merge, found no defect in it, so this item is closed.
   - Resume an upload after a long break in the connection. Today the browser retries a piece 4 times over about 8 seconds, from the place the server names. After that it drops the upload, and the file must be added again from the start.
   - Import a stat block from a real rulebook export, kept out of the repository. Only invented text has been tried.
   - Sign in to a server from a real browser and use the media library and the monster library there. The checks used headless Chrome against servers on this computer.
   - SRD 5.1 has two source values the build could not resolve (one check and one damage). `node tools/build-srd.mjs <dnd5e checkout> --report` prints the two counts and writes no files. It does not name the monsters.

Done on 2026-12-25: the optional server (`server/server.js`, `docs/server.md`).

Done on 2026-12-25: GitHub Pages is on at https://rathji.github.io/battle-map-forge/ and the browser checks moved into `tests/`.
