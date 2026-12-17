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
6. In nginx-proxy-manager, add a proxy host for the domain that forwards to `http` `retroquack` port `2567`, with Websockets Support and Block Common Exploits on, Cache Assets off, and a Let's Encrypt certificate with Force SSL.

## Settings

| Variable | Default | Meaning |
|---|---|---|
| `TEAM_KEY_HASH` | none | Required. The server refuses to start without it. |
| `FACILITATOR_KEY_HASH` | none | Required. The server refuses to start without it. Whoever sends the key can take the role of facilitator, with the same limit on failed attempts per address, counted apart from the team key's. |
| `DATA_DIR` | `/app/data` in the image, `./data` in development | The folder of the database and, later, the images. Compose mounts the `retroquack-data` volume there. |
| `CLIENT_IP_HEADER` | `x-real-ip` | nginx-proxy-manager overwrites `X-Real-IP` with the address of the visitor, so the limit of failed keys counts each visitor apart. |
| `PROXY_NETWORK` | `nginxproxymanager_default` | The Docker network of the proxy. |

Cache Assets stays off because the server sets its own `Cache-Control`: content-hashed files are immutable, and the rest are checked on every visit.

A server started with `--development` and no hashes uses the keys `cuac` for the team and `pato` for the facilitator, and says so in its log.

Upgrading from 0.2.0: add `FACILITATOR_KEY_HASH` to `.env` before the redeploy, because Compose stops with an error when it is missing.

## Data

The database `retroquack.db` lives in the named volume `retroquack-data`, mounted at `/app/data`. Images will go in the same folder. A volume is not part of the image or of the container, so `docker compose up -d --build`, `docker compose down` and `docker image prune` leave it alone. Only `docker compose down -v` or `docker volume rm retroquack-data` delete it.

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
```

Keep copies off the Pi, since the volume and the backup share a disk otherwise.

### Restore

```sh
docker compose stop
docker run --rm -v retroquack-data:/data -v "$PWD":/backup alpine sh -c 'rm -rf /data/* /data/.[!.]* ; tar xzf /backup/retroquack-data-<date>.tgz -C /data && chown -R 1000:1000 /data'
docker compose start
```

The `node` user of the image has the id 1000. For a single database snapshot from the running backup, stop the server, copy the file over `/app/data/retroquack.db` in the volume the same way, delete the `retroquack.db-wal` and `retroquack.db-shm` files beside it, give it to the `node` user with `docker run --rm -v retroquack-data:/data alpine chown 1000:1000 /data/retroquack.db`, and start again. A file owned by root opens read-only, and the server fails on its first write.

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
