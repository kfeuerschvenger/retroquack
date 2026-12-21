# Deployment

RetroQuack runs as one container on a Raspberry Pi, behind nginx-proxy-manager, at `https://retroquack.feuerschvenger.com`. The image serves the built client and the Colyseus office on port 2567, and the port is not published on the host.

```mermaid
flowchart LR
    B[Browser] -->|HTTPS and WebSocket| P[nginx-proxy-manager]
    P -->|http://retroquack:2567| R[retroquack container]
    R --> V[(Volume retroquack-data at /app/data)]
    subgraph D[Docker network nginxproxymanager_default]
        P
        R
    end
```

## Redeploy

Push to `main`, then run from any machine with SSH access to the Pi:

```sh
ssh <user>@<pi> '~/repos/retroquack/scripts/redeploy.sh'
```

The script pulls `main`, rebuilds the image on the Pi, restarts the container and removes dangling images. A build takes about 35 seconds.

## First install

1. Clone the repository into `~/repos/retroquack` on the Pi.
2. Create the hash of the team key on a machine with Node 24 or later: `npm run hash-key --workspace server`.
3. Create the hash of the facilitator key the same way: `npm run hash-facilitator-key --workspace server`. Use a different key from the team's, because the team key is shared with everybody and the facilitator key is not.
4. On the Pi, write both lines to `~/repos/retroquack/.env` as `TEAM_KEY_HASH=<hash>` and `FACILITATOR_KEY_HASH=<hash>`, with mode 600. The file is gitignored.
5. Run `docker compose up -d --build` in that folder. Compose creates the `retroquack-data` volume.
6. In nginx-proxy-manager, add a proxy host for the domain that forwards to `http` `retroquack` port `2567`, with Websockets Support and Block Common Exploits on, Cache Assets off, and a Let's Encrypt certificate with Force SSL. In its Advanced tab add `client_max_body_size 13m;`, because nginx refuses bodies over 1 MB by default and an image may weigh up to 12 MB.

## Settings

| Variable | Default | Meaning |
|---|---|---|
| `TEAM_KEY_HASH` | none | Required. The server refuses to start without it. |
| `FACILITATOR_KEY_HASH` | none | Required. The server refuses to start without it. Whoever sends the key can take the role of facilitator, with the same limit on failed attempts per address, counted apart from the team key's. |
| `DATA_DIR` | `/app/data` in the image, `./data` in development | The folder of the database and of the images (in `images/`). Compose mounts the `retroquack-data` volume there. |
| `IMAGE_WORKERS` | `1` | How many images are converted at the same time. One is right for a Raspberry Pi: a second conversion would only slow the first. |
| `CLIENT_IP_HEADER` | `x-real-ip` | nginx-proxy-manager overwrites `X-Real-IP` with the address of the visitor, so the limit of failed keys counts each visitor apart. |
| `PROXY_NETWORK` | `nginxproxymanager_default` | The Docker network of the proxy. `CLIENT_IP_HEADER` is trusted from any container on this network, so it must hold only the proxy and services that you trust. |

Cache Assets stays off because the server sets its own `Cache-Control`: content-hashed files are immutable, and the rest are checked on every visit.

A server started with `--development` and no hashes uses the keys `cuac` for the team and `pato` for the facilitator, and says so in its log.

Upgrading from 0.2.0: add `FACILITATOR_KEY_HASH` to `.env` before the redeploy, because Compose stops with an error when it is missing.

## Data

The database `retroquack.db` lives in the named volume `retroquack-data`, mounted at `/app/data`. The images of the notes go in the same volume, in `/app/data/images`, so the first backup below covers them. A volume is not part of the image or of the container, so `docker compose up -d --build`, `docker compose down` and `docker image prune` leave it alone. Only `docker compose down -v` or `docker volume rm retroquack-data` delete it.

The server creates and updates the schema itself when it starts, with numbered migrations. A database that is newer than the server (after going back to an older version) is refused instead of being damaged.

Find the volume on the host:

```sh
docker volume inspect retroquack-data --format '{{ .Mountpoint }}'
```

That is usually `/var/lib/docker/volumes/retroquack-data/_data`, and only root can read it.

### Back up

The database uses write-ahead logging, so copying the file while the server writes can give an inconsistent copy. Pick one of these:

```sh
# Stopped, for a copy of everything in the volume. The office is closed for a few seconds.
docker compose stop
docker run --rm -v retroquack-data:/data -v "$PWD":/backup alpine tar czf /backup/retroquack-data-$(date +%F).tgz -C /data .
docker compose start

# Running, for the database alone. VACUUM INTO writes a consistent snapshot, which `docker cp` takes out.
docker compose exec retroquack node -e "new (require('node:sqlite').DatabaseSync)('/app/data/retroquack.db').exec(\"VACUUM INTO '/tmp/snapshot.db'\")"
docker cp retroquack:/tmp/snapshot.db ./retroquack-$(date +%F).db
docker compose exec retroquack rm /tmp/snapshot.db

# Running, for the images. A file is named by its hash and never changes, so copying while the server runs is safe.
docker cp retroquack:/app/data/images ./retroquack-images-$(date +%F)
```

A snapshot of the database without the images leaves notes that show a broken picture, so keep both together.

Keep copies off the Pi, since the volume and the backup share a disk otherwise.

### Restore

```sh
docker compose stop
docker run --rm -v retroquack-data:/data -v "$PWD":/backup alpine sh -c 'rm -rf /data/* /data/.[!.]* ; tar xzf /backup/retroquack-data-<date>.tgz -C /data && chown -R 1000:1000 /data'
docker compose start
```

The `node` user of the image has the id 1000. For a single database snapshot from the running backup, stop the server, copy the file over `/app/data/retroquack.db` in the volume the same way, delete the `retroquack.db-wal` and `retroquack.db-shm` files beside it, give it to the `node` user with `docker run --rm -v retroquack-data:/data alpine chown 1000:1000 /data/retroquack.db`, and start again. A file owned by root opens read-only, and the server fails on its first write.

## Images

```mermaid
flowchart LR
    B[Browser] -->|file or link| R[POST /images]
    R -->|ticket checked| Q[Queue of 4]
    Q --> W[Worker thread with sharp]
    W -->|WebP named by hash| F[(/app/data/images)]
    G[GET /images/hash.webp] --> F
```

- A person gets a ticket from the office over the connection that already proved the team key, and sends it with each image. The team key never travels again, and the server never stores which ticket sent which image.
- Limits: 12 MB for an original, 24 million pixels for a still and 40 million for all the frames of an animation, 300 frames, 5 MB stored, 8 images a minute per connection and 30 per address, 100 MB an hour per address, 6 images in flight and 4 waiting, 15 seconds to download a link, 35 seconds per conversion, an answer within 50 seconds whatever happens (under the 60 seconds that nginx waits, so no `proxy_read_timeout` is needed), 1 GB of images in all. One image per note and 40 notes with an image per board.
- A link is fetched only from `media.giphy.com`, `media0` to `media4.giphy.com`, `i.giphy.com`, `media.tenor.com` and `c.tenor.com`, over https, to a public address that the server checked itself.
- The sharp prebuilt binaries for Alpine on arm64 (`@img/sharp-linuxmusl-arm64` and `@img/sharp-libvips-linuxmusl-arm64`) install with `npm ci`, so the image needs no extra system package.
- Images that no note shows are removed when the server starts, when a retro is closed and every 10 minutes, once they are 24 hours old, so a draft keeps its image across a restart. When the folder is full, unreferenced images older than an hour are removed, the oldest first, to make room; an image that a note shows is never removed, and a new image is refused if nothing else can go.
- The licences of sharp (Apache-2.0) and of libvips (LGPL-3.0-or-later) ship inside `node_modules/sharp` and `node_modules/@img/*`, and `npm ci --omit=dev` keeps them in the image. `.dockerignore` does not exclude them.

## Feedback

Anybody in the office can leave an opinion about the app in the suggestion box, in any phase. Each opinion is a row of the `feedback` table with the version of the app that the server ran, its text, the name that the person chose to type (empty for an anonymous one) and the time. No session, address or character is stored. The window of the box lists the opinions, the newest first and 20 at a time, to everybody who is in the office (it travels over the authenticated room, never over HTTP, and each opinion carries only its number, text, name, version and date), so the name that somebody types is shown to the whole office. Limits: a page of the list can be asked for every 300 milliseconds per connection, one opinion per connection every 30 seconds, 10 per address per day (the address lives only in the memory of the server; without `CLIENT_IP_HEADER` every visitor shares one address, so the daily cap is global for the whole office), 1000 characters of text, 40 of name, and 5000 rows in all, after which the box answers that it is full. A full box or a failing disk costs the sender neither the 30 seconds nor a place in the day. The per-address cap only slows one source: somebody with many addresses can still fill the box with junk. The remedy is moderation over SSH, with `--delete <id>` for single opinions or `--prune-before <date>` for a wave of them, as shown below.

From any machine with SSH access, run the script that sits beside `redeploy.sh`. It runs the read command inside the container and forwards its arguments, and its output can be piped:

```sh
ssh <user>@<pi> '~/repos/retroquack/scripts/feedback.sh'
ssh <user>@<pi> '~/repos/retroquack/scripts/feedback.sh --since 2026-12-01'
ssh <user>@<pi> '~/repos/retroquack/scripts/feedback.sh --json' | jq '.[].text'
ssh <user>@<pi> '~/repos/retroquack/scripts/feedback.sh --prune-before 2026-06-01 --yes'
# Moderation: show opinion 12 (the number that the list and the output carry), then delete it.
ssh <user>@<pi> '~/repos/retroquack/scripts/feedback.sh --delete 12'
ssh <user>@<pi> '~/repos/retroquack/scripts/feedback.sh --delete 12 --yes'
```

On the Pi itself, the same commands without opening the database by hand:

```sh
docker compose exec retroquack npm run feedback --workspace server
docker compose exec retroquack npm run feedback --workspace server -- --since 2026-12-01 --version 0.13.0 --limit 20
# For a pipe, call node directly: npm prints a banner on the standard output, and -T stops docker from allocating a terminal.
docker compose exec -T retroquack node server/src/feedbackCommand.ts --json | jq '.[].text'
# Delete the opinions older than a date. Without --yes it only counts them.
docker compose exec retroquack node server/src/feedbackCommand.ts --prune-before 2026-06-01
docker compose exec retroquack node server/src/feedbackCommand.ts --prune-before 2026-06-01 --yes
# Delete one opinion by its number. Without --yes it only shows it.
docker compose exec retroquack node server/src/feedbackCommand.ts --delete 12 --yes
```

Options go after `--` with npm: `--since <date>` (`2026-12-01` or `2026-12-01T09:30:00Z`, UTC), `--version <x.y.z>`, `--limit <n>` for the newest ones, and `--json`. It prints the oldest first, indents every line of the text and drops control characters from it, and opens the file read-only from `DATA_DIR`, so the server keeps running. Only `--prune-before` or `--delete <id>`, each with `--yes`, opens it for writing, and they take no other option. A deleted opinion leaves the list of anybody who opens the box again; a window that was already open keeps it until it is closed. The command needs nothing that the runtime image lacks: it uses `node:sqlite`, `server/src` and the `server/package.json` that the image copies, and no development dependency.

## Load test

Run from a machine with the repository installed, with the real key in the environment:

```sh
TEAM_KEY='<key>' npm run load --workspace server -- --url https://retroquack.feuerschvenger.com --people 25 --seconds 30
```

A full room keeps dropped seats for 45 seconds, so wait that long between runs. Measure the container with `docker stats retroquack` on the Pi.

Measured through the proxy, from the local network, with 25 people for 30 seconds:

| Measure | Value |
|---|---|
| Delay until the others see a step, median / 95% / 99% | 64 / 70 / 79 ms |
| Time between updates, median / 99% | 66 / 86 ms |
| Sent by the server | 0.84 Mbit/s |
| Corrected steps, lost connections | 0, 0 |
| Container processor | 5 to 7% of one core, 0.1% idle |
| Container memory | about 50 MB |
