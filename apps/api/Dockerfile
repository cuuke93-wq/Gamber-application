# Build from the repository root: docker build -f apps/api/Dockerfile .
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci --workspace apps/api --include-workspace-root
COPY apps/api apps/api
RUN npm run build -w apps/api

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/node_modules node_modules
COPY --from=build /app/apps/api/dist apps/api/dist
COPY --from=build /app/apps/api/drizzle apps/api/drizzle
COPY --from=build /app/apps/api/src apps/api/src
COPY apps/api/package.json apps/api/
WORKDIR /app/apps/api
RUN addgroup -S gamber && adduser -S gamber -G gamber && mkdir -p /data/storage && chown gamber /data/storage
USER gamber
EXPOSE 4000
# Migrations run on start; they are idempotent.
CMD ["sh", "-c", "npx tsx src/db/migrate.ts && node dist/main.js"]
