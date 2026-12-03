# Imágenes base fijadas por digest para builds reproducibles; Dependabot las actualiza.
ARG NODE_IMAGE=node:24-alpine@sha256:da569d43a16b0fb87cfd57abdbf55e8bf7175a19683ebca4328bbddb68061a4c
ARG NGINX_IMAGE=nginx:alpine@sha256:7fc0fb4af7bf006aeb31aea88069976060f8f0a0a86b667126742cc17f4e31ae

# --- Etapa de build ---
FROM ${NODE_IMAGE} AS build
RUN corepack enable && corepack prepare pnpm@11.21.0 --activate
WORKDIR /app

# Instala dependencias primero para aprovechar el caché de capas
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
RUN pnpm install --frozen-lockfile

# Copia el código fuente y compila en modo producción
COPY . .
RUN pnpm run build

# --- Etapa de runtime ---
# Nginx alpine ultra-slim para servir el bundle estático de Angular
FROM ${NGINX_IMAGE} AS runtime
# Parches del sistema publicados después de la imagen base.
RUN apk upgrade --no-cache
ARG APP_VERSION=local
LABEL org.opencontainers.image.title="azkin-frontend" \
      org.opencontainers.image.version="${APP_VERSION}" \
      org.opencontainers.image.licenses="SSPL-1.0 OR LicenseRef-Azkin-Commercial"

# Plantilla de nginx (se completa con las variables AZKIN_* al arrancar), cabeceras comunes y
# el script que arma la lista de proxies de confianza.
ENV AZKIN_SERVER_NAME=_ \
    AZKIN_TRUSTED_PROXIES= \
    NGINX_ENVSUBST_FILTER=^AZKIN_
COPY nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY nginx/security-headers.conf /etc/nginx/azkin/security-headers.conf
COPY --chmod=755 nginx/15-azkin-trusted-proxies.sh /docker-entrypoint.d/15-azkin-trusted-proxies.sh

# Copia los archivos compilados de Angular al directorio público de Nginx
COPY --from=build /app/dist/frontend/browser /usr/share/nginx/html

EXPOSE 80
HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1/ || exit 1
CMD ["nginx", "-g", "daemon off;"]
