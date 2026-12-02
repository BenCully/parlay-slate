FROM node:24-bookworm

WORKDIR /app

RUN apt-get update \
  && apt-get install -y --no-install-recommends curl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build:web \
  && npx playwright install --with-deps chromium

ENV HOST=0.0.0.0
ENV PORT=8787

EXPOSE 8787

CMD ["node", "build/server/index.js"]
