# Build tools stay in the first stage. The runtime image keeps production
# dependencies, curl, and Chromium for share capture. Run this image as the
# parlay user. Keep the container read-only except a volume at /data for
# runs, snapshots, odds-cache, and espn-cache. Do not pass --privileged and
# do not add CAP_SYS_ADMIN. Do not add --no-sandbox to Chromium.
FROM node:24-bookworm AS build

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build:web

FROM node:24-bookworm

RUN apt-get update \
  && apt-get install -y --no-install-recommends curl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY --from=build /app/node_modules/playwright ./node_modules/playwright
COPY --from=build /app/node_modules/playwright-core ./node_modules/playwright-core

ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
RUN node node_modules/playwright/cli.js install --with-deps chromium \
  && chmod -R a+rX /ms-playwright

COPY --from=build /app/build ./build

ENV HOST=0.0.0.0
ENV PORT=8787
ENV PARLAY_DATA_ROOT=/data

RUN groupadd --system --gid 10001 parlay \
  && useradd --system --uid 10001 --gid parlay --create-home --home-dir /home/parlay parlay \
  && mkdir -p /data \
  && chown parlay:parlay /data

USER parlay

EXPOSE 8787

CMD ["node", "--disable-warning=ExperimentalWarning", "build/server/index.js"]
