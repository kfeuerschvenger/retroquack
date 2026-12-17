# Deployment

RetroQuack runs as one container on a Raspberry Pi, behind nginx-proxy-manager, at `https://retroquack.feuerschvenger.com`. The image serves the built client and the Colyseus office on port 2567, and the port is not published on the host.

```mermaid
flowchart LR
    B[Browser] -->|HTTPS and WebSocket| P[nginx-proxy-manager]
    P -->|http://retroquack:2567| R[retroquack container]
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
3. On the Pi, write it to `~/repos/retroquack/.env` as `TEAM_KEY_HASH=<hash>`, with mode 600. The file is gitignored.
4. Run `docker compose up -d --build` in that folder.
5. In nginx-proxy-manager, add a proxy host for the domain that forwards to `http` `retroquack` port `2567`, with Websockets Support and Block Common Exploits on, Cache Assets off, and a Let's Encrypt certificate with Force SSL.

## Settings

| Variable | Default | Meaning |
|---|---|---|
| `TEAM_KEY_HASH` | none | Required. The server refuses to start without it. |
| `CLIENT_IP_HEADER` | `x-real-ip` | nginx-proxy-manager overwrites `X-Real-IP` with the address of the visitor, so the limit of failed keys counts each visitor apart. |
| `PROXY_NETWORK` | `nginxproxymanager_default` | The Docker network of the proxy. |

Cache Assets stays off because the server sets its own `Cache-Control`: content-hashed files are immutable, and the rest are checked on every visit.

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
