# One image that serves the built client and the Colyseus office on port 2567.
# Node 24 or later runs the server's TypeScript directly, so the server needs no build step.

FROM node:26-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY client/package.json client/
RUN npm ci --no-audit --no-fund
COPY shared shared
COPY client client
RUN npm run build

FROM node:26-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS runtime
ENV NODE_ENV=production
# Everything that must survive a redeploy lives here, in a volume that docker-compose.yml mounts.
ENV DATA_DIR=/app/data
WORKDIR /app
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY client/package.json client/
RUN npm ci --omit=dev --no-audit --no-fund --workspace server --workspace shared && npm cache clean --force
COPY shared/src shared/src
COPY server/src server/src
COPY --from=build /app/client/dist client/dist
# Made before the volume is mounted, so that a new volume copies this folder and its owner, and the server can write to it.
RUN mkdir -p /app/data && chown node:node /app/data
USER node
EXPOSE 2567
# Busybox wget: a second Node process for each check would cost about 40 MB and a burst of processor.
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD ["wget", "-q", "-O", "/dev/null", "http://127.0.0.1:2567/health"]
CMD ["node", "server/src/main.ts"]
