# GAMBER all-in-one image: website + API in one container (the website proxies /api to the API on localhost).
# Build: docker build -t gamber .     Run: see docs/DEPLOYMENT.md (needs DATABASE_URL and secrets).
FROM node:22-slim
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci
COPY apps apps
COPY scripts/start-all.sh scripts/
# API_URL is baked into the website's proxy rules at build time: the API runs in the same container.
ENV API_URL=http://127.0.0.1:4000
RUN npm run build -w apps/api && npm run build -w apps/web \
 && mkdir -p /app/storage && chown -R node:node /app/storage /app/apps/web/.next
ENV NODE_ENV=production STORAGE_DIR=/app/storage TRUST_PROXY=loopback
USER node
EXPOSE 3000
CMD ["bash", "scripts/start-all.sh"]
