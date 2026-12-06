# Offizielles Node-Image statt Nixpacks, damit Sicherheitsupdates von Node
# bei jedem Build mit --pull automatisch übernommen werden.
FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
# Der Build prüft nur, ob die Variablen gesetzt sind, und baut sie nicht ein
# (geprüft). Echte Werte setzt Coolify zur Laufzeit; so landen keine
# Secrets in den Image-Layern.
RUN DB_HOST=build DB_PORT=3306 DB_USER=build DB_PASSWORD=build DB_NAME=build \
    ENCRYPTION_KEY=YnVpbGQtcGxhY2Vob2xkZXItbm90LWEtcmVhbC1rZXk= \
    npm run build && npm prune --omit=dev

FROM node:22-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
COPY --from=build --chown=node:node /app/package.json ./
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/.next ./.next
COPY --from=build --chown=node:node /app/public ./public
# Migrationen im Container: `npm run migrate` (siehe CLAUDE.md). Der Runner ist
# reines JavaScript und braucht nur mysql2, das im Image ohnehin vorhanden ist.
COPY --from=build --chown=node:node /app/sql ./sql
COPY --from=build --chown=node:node /app/scripts/migrate.mjs ./scripts/migrate.mjs
COPY --from=build --chown=node:node /app/next.config.mjs ./
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["npm", "start"]
