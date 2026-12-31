# TranSec — صورة واحدة تخدم الخدمات السبع (central / ipn / bank-a / bank-b / bank-c / bank-d / bank-e)
FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build:web

FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production
# The transfer key is an SVG rendered by sharp, and librsvg draws text through
# fontconfig: without a font installed every letter comes out as an empty box.
# This lives in the image, not in a running container, so a rebuild keeps it.
RUN apt-get update \
 && apt-get install -y --no-install-recommends fontconfig fonts-dejavu-core \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/src ./src
COPY --from=build /app/scripts ./scripts
COPY --from=build /app/web/dist ./web/dist
COPY --from=build /app/tsconfig.json ./tsconfig.json
EXPOSE 4000
CMD ["node", "node_modules/tsx/dist/cli.mjs", "src/central/index.ts"]
