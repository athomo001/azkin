# Imágenes base fijadas por digest para builds reproducibles; Dependabot las actualiza.
ARG NODE_IMAGE=node:24-alpine@sha256:0b019592717d952c939500c73f855a8441f7b6d0b9ad4b4cdcaf086c7de477c4
ARG NGINX_IMAGE=nginx:alpine@sha256:15306c4d74667b1bc983f3683fd35331b2eceb1325c860df6905b568b3a0ebbb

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
# Parches del sistema publicados después de la imagen base (en CI se invalida por corrida).
ARG OS_PATCH_SEED=local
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
