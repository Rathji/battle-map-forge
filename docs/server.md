# Running the server

The app works with no server. It then keeps saved tables in the browser that made them.

The server is for a dungeon master who uses more than one device. It keeps the tables as files, so a laptop, a phone and a tablet open the same list. It also feeds a read-only player display to a television or tablet on the network.

It is one file, `server/server.js`. It needs Node 18 or later and nothing else.

## On one computer

```
node server/server.js
```

Open `http://localhost:8777/`. Only this computer can connect, and no password is asked.

## On a home network

Set a password, then listen on every network address:

```
BMF_PASSWORD='choose your own' node server/server.js --host 0.0.0.0
```

In PowerShell:

```
$env:BMF_PASSWORD = 'choose your own'; node server/server.js --host 0.0.0.0
```

Other devices open `http://<this computer's address>:8777/` and enter the password once. The server refuses to listen on the network with no password, unless `--no-password` is given.

## Options

| Option | Environment variable | Default | Meaning |
|---|---|---|---|
| `--host` | `BMF_HOST` | `127.0.0.1` | Address to listen on |
| `--port` | `BMF_PORT` | `8777` | Port |
| `--data` | `BMF_DATA` | `data/` in the repository | Folder for tables, groups and the server's secret |
| | `BMF_PASSWORD` | none | Password that other devices enter |
| `--no-password` | | off | Allows a network address, or an extra host name, with no password |
| `--media-file-mb` | `BMF_MEDIA_FILE_MB` | 500 | Largest picture or video the media library takes, in megabytes. |
| `--media-total-gb` | `BMF_MEDIA_TOTAL_GB` | 20 | Room the media library may use in the data folder, in gigabytes. |
| `--public-url` | `BMF_PUBLIC_URL` | none | Address other devices use to reach the server, such as `http://192.168.1.20:8777/`. The display link is built from it. Needed when the server cannot see that address: in Docker, through a tunnel, or on a remapped port. The server also answers to that host name, so the option needs a password, as `--allow-host` does |
| `--allow-host` | `BMF_ALLOW_HOST` | none | Extra host name to answer to, for a reverse proxy. Repeat the option, or separate names with commas in the variable |

## Docker

```
docker build -t battle-map-forge .
docker run -d -p 8777:8777 -e BMF_PASSWORD='choose your own' -e BMF_PUBLIC_URL='http://192.168.1.20:8777/' -v bmf-data:/data battle-map-forge
```

Set `BMF_PUBLIC_URL` to the address of the computer that runs Docker. A container sees only its own internal address, so without it the display link is wrong when the page is opened as `localhost`.

## Player display on another device

Open a table, then the Session tab. It shows an address ending in `?display=1`. Open that address on the television or tablet.

The display shows what players may see: the map, fog and tokens. Hit points, notes and the log never leave the table window. The display cannot change anything. With a password set, the address carries a display key, so the television needs no password.

## Media library

The library takes PNG, JPEG, WebP and GIF pictures, and MP4 and WebM video. A browser sends a file in pieces of 4 MB, so a proxy in front of the server needs to allow request bodies of 4 MB. Each file is served at `media/<id>` under its stored type. With a password set, that address answers to a signed-in device or to the display key, which the display link already carries. Video plays without sound on the player display.

## What is stored and where

- `data/tables/<id>.json` holds one saved table each.
- `data/groups.json` holds the saved object groups.
- `data/settings.json` holds the appearance: theme colours, the campaign title and the banner image.
- `data/journal.json` holds the session notes.
- `data/monsters.json` holds your own stat blocks and monster pictures. The built-in SRD monsters ship with the app and are not stored here.
- `data/media/` holds the media library: one file per picture or video, named by its id, and `index.json` with the names, albums and captions. When that list cannot be read, the server keeps a copy as `index.damaged.json` and lists the files again by their content, under the name Recovered file.
- `data/secret` holds a random value. Sign-in tokens and the display key come from it. Delete it to end every sign-in and change the display key.

Back up the `data` folder to back up everything.

## Two devices on one table

Each save carries the revision the device last read. When another device saved in between, the server refuses the save. The app then asks which copy to keep. Deleting a table and saving the object groups follow the same rule. A table open on two devices does not update live on the other one.

Edits caught as a page closes are sent on the next visit. When the server has moved on by then, they arrive as a separate table named "(recovered)".

The display shows one table at a time: the one that sent a picture last.

## Behind a reverse proxy

A proxy such as Caddy or nginx can add HTTPS in front of the server. Leave the server on `127.0.0.1`, set `BMF_PASSWORD`, and name the public host:

```
BMF_PASSWORD='choose your own' node server/server.js --allow-host map.example.org
```

The server refuses `--allow-host` with no password, because the proxy lets other machines in. Every visitor then reaches the server from the proxy's address, so the limit on wrong passwords counts them all together.

## Limits and safety

- The connection is plain HTTP. On a network, the password and the tables travel unencrypted. Use it on a network you trust, or put an HTTPS reverse proxy in front.
- Changing the password ends every sign-in and changes the display address.
- One password covers everything. There are no user accounts.
- Ten wrong passwords from one address block sign-in from it for 5 minutes.
- A server that listens only on this computer answers only to the names `localhost`, `127.0.0.1` and `::1`, plus any name given with `--allow-host` or `--public-url`.
- The server holds at most 200 tables, and one table may be at most 64 MB.
- A browser treats `http://` on a network address as not secure, so install and offline caching work only at `localhost` or behind HTTPS.
