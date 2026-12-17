# Imagen base fijada por digest para builds reproducibles; Dependabot la actualiza (.github/dependabot.yml).
ARG NODE_IMAGE=node:24-alpine@sha256:0b019592717d952c939500c73f855a8441f7b6d0b9ad4b4cdcaf086c7de477c4

# --- Dependencias de producción ---
FROM ${NODE_IMAGE} AS deps
RUN corepack enable && corepack prepare pnpm@11.21.0 --activate
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
RUN pnpm install --prod --frozen-lockfile

# --- Build ---
FROM ${NODE_IMAGE} AS build
RUN corepack enable && corepack prepare pnpm@11.21.0 --activate
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
RUN pnpm install --frozen-lockfile
COPY tsconfig.json ./
COPY scripts ./scripts
COPY src ./src
RUN pnpm run build

# --- Runtime: solo Node, las dependencias de producción y el build (sin pnpm ni código fuente) ---
FROM ${NODE_IMAGE} AS runtime
ARG APP_VERSION=local
LABEL org.opencontainers.image.title="azkin-backend" \
      org.opencontainers.image.version="${APP_VERSION}" \
      org.opencontainers.image.licenses="SSPL-1.0 OR LicenseRef-Azkin-Commercial"
WORKDIR /app
ENV NODE_ENV=production \
    AZKIN_APP_VERSION=${APP_VERSION}
# Parches del sistema publicados después de la imagen base (en CI se invalida por corrida);
# iputils: binario `ping` para el checker ICMP; ca-certificates: HTTPS saliente.
# npm y corepack no se usan en ejecución y se quitan.
# /app/data: la base SQLite, único directorio escribible (en compose, el volumen ./data/sqlite).
ARG OS_PATCH_SEED=local
RUN apk upgrade --no-cache \
    && apk add --no-cache iputils ca-certificates \
    && install -d -o node -g node /app/data \
    && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
       /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack
COPY --from=deps --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --chown=node:node package.json ./
# Usuario sin privilegios (uid 1000 de la imagen). El ping necesita CAP_NET_RAW, que se otorga en
# compose con cap_add.
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
CMD ["node", "dist/main.js"]
