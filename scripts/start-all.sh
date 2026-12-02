#!/usr/bin/env bash
# Starts GAMBER as a single service: API on an internal port, website on $PORT (proxies /api to the API).
# Used by the root Dockerfile (Render, any VPS, any container host).
set -euo pipefail
APP=${APP_DIR:-/app}
WEB_PORT=${PORT:-3000}
API_PORT=${API_PORT:-4000}

cd "$APP/apps/api"
echo "→ Applying database migrations"
npx tsx src/db/migrate.ts
echo "→ Loading reference data${SEED_DEMO:+ and demo data}"
if [ "${SEED_DEMO:-false}" = "true" ]; then npx tsx src/db/seed.ts --demo; else npx tsx src/db/seed.ts; fi

echo "→ Starting API on :$API_PORT"
PORT=$API_PORT node dist/main.js &
API_PID=$!
for i in $(seq 1 60); do
  if node -e "fetch('http://127.0.0.1:$API_PORT/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"; then break; fi
  sleep 1
done

echo "→ Starting website on :$WEB_PORT"
cd "$APP/apps/web"
npx next start -p "$WEB_PORT" -H 0.0.0.0 &
WEB_PID=$!

# If either process exits, stop the container so the platform restarts it.
wait -n "$API_PID" "$WEB_PID"
echo "A process exited; shutting down" >&2
kill "$API_PID" "$WEB_PID" 2>/dev/null || true
exit 1
