# --- Etapa de build ---
FROM node:24-alpine AS build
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
FROM nginx:alpine AS runtime
ARG APP_VERSION=1.1.0
LABEL org.opencontainers.image.version="${APP_VERSION}"

# Plantilla de nginx (se completa con las variables AZKIN_* al arrancar), cabeceras comunes y
# el script que arma la lista de proxies de confianza.
ENV AZKIN_SERVER_NAME=_     AZKIN_TRUSTED_PROXIES=     NGINX_ENVSUBST_FILTER=^AZKIN_
COPY nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY nginx/security-headers.conf /etc/nginx/azkin/security-headers.conf
COPY --chmod=755 nginx/15-azkin-trusted-proxies.sh /docker-entrypoint.d/15-azkin-trusted-proxies.sh

# Copia los archivos compilados de Angular al directorio público de Nginx
COPY --from=build /app/dist/frontend/browser /usr/share/nginx/html

EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
