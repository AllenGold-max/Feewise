# Dev image: dependencies are installed into the image; source is bind-mounted by docker-compose.yml.
FROM node:22-bookworm-slim

# Prisma's query engine needs OpenSSL.
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

RUN npm install -g pnpm@9.15.9

WORKDIR /app

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml* ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
COPY packages/matching/package.json packages/matching/
COPY packages/fixtures/package.json packages/fixtures/
# The api postinstall runs `prisma generate`, which needs the schema.
COPY apps/api/prisma/schema.prisma apps/api/prisma/

RUN if [ -f pnpm-lock.yaml ]; then pnpm install --frozen-lockfile; else pnpm install; fi
