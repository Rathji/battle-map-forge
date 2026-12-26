# Next steps

Updated 2026-12-25.

1. Add a per-token switch that hides a token and its sight from the player display. Today fog on the display uses every token's sight, so a monster reveals its surroundings.
2. Add token light radius and darkvision, freehand drawing and condition markers.
3. Try install and offline use on a real phone from the live page, and fix what that shows. Only headless Chrome has checked them so far.

4. Make a table open on two devices update live on the other one. Today the second save is refused and the app asks which copy to keep.
5. Try the server on a real home network with a phone and a television. The Docker image was built and run on a Linux Docker host on 2026-12-25: 24 API checks passed and saved tables survived a rebuild. No browser, phone or television has used it yet.
6. Let the server use a Let's Encrypt certificate. Plan: `--cert` and `--key` options for HTTPS, a reload when a renewal replaces the files, and a plain HTTP port that redirects to HTTPS and serves the `/.well-known/acme-challenge/` files certbot writes. Add a `docs/server.md` section for certbot and for a reverse proxy such as Caddy. Today the server speaks plain HTTP only.

Done on 2026-12-25: the optional server (`server/server.js`, `docs/server.md`).

Done on 2026-12-25: GitHub Pages is on at https://rathji.github.io/battle-map-forge/ and the browser checks moved into `tests/`.
