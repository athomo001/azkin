# Manual de Instalación con Docker

Azkin está pensado para desplegarse completamente vía Docker Compose: no requiere instalar
Node.js, pnpm ni un servidor de base de datos en el host (los datos viven en un archivo SQLite). Este documento cubre la instalación paso a paso, tanto para
producción como para desarrollo con hot-reload, además de las tareas operativas más comunes
(actualizar, respaldar datos, servir HTTPS) y problemas frecuentes.

---

## 1. Requisitos previos

- **Docker Engine** con el plugin **Docker Compose v2** (comando `docker compose`, sin guion).
  Verifica con:
  ```bash
  docker --version
  docker compose version
  ```
- Puerto libre en el host: `80` (frontend) — es el único punto de entrada público por defecto. El backend no publica ningún puerto salvo que lo habilites explícitamente para
  depuración (ver [§12](#12-requisitos-de-red-puertos-y-protocolos)). Configurable — ver
  [§3](#3-configurar-las-variables-de-entorno).
- Disco **local** para `./data/sqlite` (SSD recomendado). Nunca una carpeta en NFS/SMB ni
  compartida entre instancias: SQLite en modo WAL necesita un disco local.
- No se necesita clonar `spec/` para levantar el sistema: es documentación funcional local, no
  código.

---

## 2. Obtener los archivos

Hay dos formas de instalar Azkin. Las dos usan el mismo `compose.yaml` y el mismo `.env`:

| | Imágenes publicadas (recomendada) | Construcción local |
|---|---|---|
| Qué descarga el servidor | Imágenes listas de GHCR (`ghcr.io/athomo001/azkin-backend` y `azkin-frontend`) | El código fuente; las imágenes se compilan en el servidor |
| Tiempo de instalación | Segundos | Varios minutos, y más RAM durante el build |
| Cuándo conviene | Producción | Si modificas el código, o el servidor no puede llegar a `ghcr.io` |

**Con imágenes publicadas** basta con dos archivos de la versión que vas a instalar (reemplaza
`v2.0.0` por la versión elegida en [Releases](https://github.com/athomo001/azkin/releases)):

```bash
mkdir azkin && cd azkin
VERSION=v2.0.0
BASE=https://raw.githubusercontent.com/athomo001/azkin/$VERSION
curl -fsSLO $BASE/compose.yaml
curl -fsSLO $BASE/.env.example
```

Si actualizas una instalación 1.x, descarga también `compose.migrate.yaml` (ver
[§7b](#7b-actualizar-de-1x-a-20-mongodb--sqlite)).

**Para construir localmente** (o si prefieres tener el repositorio completo):

```bash
git clone https://github.com/athomo001/azkin.git
cd azkin
git checkout v2.0.0   # opcional: una versión publicada en vez de lo último de main
```

---

## 3. Configurar las variables de entorno

Todo el stack (backend y frontend) lee un único `.env` en la **raíz** del repositorio,
que Docker Compose carga automáticamente.

```bash
cp .env.example .env
```

Variables que **debes revisar/cambiar** antes de levantar el entorno (ver [`.env.example`](../.env.example)
para el listado completo y comentado):

| Variable | Qué controla | Valor por defecto |
|---|---|---|
| `AZKIN_JWT_SECRET` | Firma los tokens de sesión. | placeholder — **obligatorio cambiar** |
| `AZKIN_FIRST_ADMIN_NAME` / `_EMAIL` / `_PASSWORD` | Cuenta Admin creada automáticamente al primer arranque (seeder), si no existe ningún Admin aún. | credenciales de ejemplo — **cámbialas** |
| `AZKIN_TLS_ENCRYPTION_KEY` | Cifra en reposo los secretos guardados en la base: federación, canales de notificación, credenciales SNMP, cabeceras de monitores y respaldos guardados. Vacío = se deriva de `AZKIN_JWT_SECRET` (funciona sin configurar nada, con un warning en el arranque). **En producción, fíjala**: con la clave derivada, rotar `AZKIN_JWT_SECRET` requiere re-cifrar los secretos guardados (ver [§8b](#8b-rotar-azkin_jwt_secret-o-fijar-azkin_tls_encryption_key)) y un único secreto filtrado compromete a la vez sesiones y datos cifrados. Generar con `openssl rand -hex 32`. | vacío (se deriva sola) |
| `AZKIN_CORS_ORIGIN` | Orígenes permitidos para HTTP/Socket.io. `*` es válido en desarrollo, pero como decisión consciente. | `*` |
| `AZKIN_APP_URL` | URL pública del frontend, usada para armar el link/botón del correo de "recuperar contraseña". Opcional: si `AZKIN_CORS_ORIGIN` ya es un dominio real (no `*`), se deriva sola de ahí — solo hace falta fijarla si quieres una URL distinta. Si ninguna de las dos está configurada como dominio real, ese correo cae a un modo degradado: solo el token en texto plano, sin link clicable (con warning visible en el log de arranque). | vacío — se deriva de `AZKIN_CORS_ORIGIN` |
| `AZKIN_TIMEZONE` | Zona horaria IANA por defecto de los **informes programados** (ej. `America/Santiago`). Cada informe guarda su propia zona —elegida en Settings → Informes, por defecto la del navegador de quien lo crea— y se envía a la hora exacta configurada en esa zona. Esta variable solo aplica a informes creados antes de esa opción o vía API sin `timezone`. Si queda vacía o no es válida: zona del proceso (en Docker, UTC), con warning en el log de arranque. | vacío |
| `AZKIN_FRONTEND_PORT` | Puerto público publicado en el host — el único por defecto (ver [§12](#12-requisitos-de-red-puertos-y-protocolos)). Cámbialo si ya usas `80`. | `80` |
| `AZKIN_BACK_PORT` | Solo tiene efecto si descomentas el bloque `ports:` del backend en `compose.yaml` (depuración directa, sin pasar por nginx). | `3000` |
| `AZKIN_DB_BACKUP_KEEP` | Copias diarias de la base que se conservan en `data/sqlite/backups` (ver [§8](#8-respaldo-y-restauración)). `0` = sin copias. | `7` |
| `AZKIN_MONGO_*` | **Solo para actualizar desde 1.x** (ver [§7b](#7b-actualizar-de-1x-a-20-mongodb--sqlite)). En una instalación nueva, déjalas comentadas: si `AZKIN_MONGO_APP_PASSWORD` tiene valor y la base SQLite no existe, el backend no arranca. | comentadas |
| `AZKIN_PROMETHEUS_USER` / `_PASS` / `_API_KEY` | Credenciales para `/metrics`. Sin ninguna configurada, el endpoint queda **inaccesible** (fail-closed) — no hay credenciales por defecto. | vacío |

> El primer Admin solo se crea si la tabla de usuarios está vacía. Si ya existe al menos un
> Admin, `AZKIN_FIRST_ADMIN_*` se ignora — gestiona cuentas adicionales desde `/settings` una vez
> dentro (ver [`docs/ARCHITECTURE.md`](./ARCHITECTURE.md) §8).

---

## 4. Producción

Levanta el stack completo (frontend servido por Nginx en el puerto `80`, API en `3000`). Los dos
servicios comparten la red bridge dedicada `azkin-network`. La base es un archivo SQLite dentro
del backend; no hay servidor de base de datos aparte. Antes del backend corre `azkin-data-init`,
un paso de un solo uso que deja `./data/sqlite` escribible para el usuario del contenedor
(uid 1000) y termina:

**Con imágenes publicadas:**

```bash
docker compose pull && docker compose up -d
```

`AZKIN_VERSION` en el `.env` elige qué imágenes se usan:

| Valor | Imágenes | Uso |
|---|---|---|
| `2.0.0` | Esa versión exacta, no cambia nunca | **Producción**: actualizas cuando tú decides |
| `2.0` | La última `2.0.x` (solo correcciones) | Producción que acepta parches automáticamente al hacer `pull` |
| `latest` | La última versión estable | Pruebas rápidas; un `pull` puede traer una versión mayor |
| `develop` | La versión de prueba (`X.Y.Z-dev.N`) de la rama `develop` | Probar cambios antes de que salgan; **no para producción** |

**Construyendo las imágenes en el servidor desde código fuente** (requiere el repositorio completo, §2 — útil cuando tienes cambios locales aún no publicados en GHCR):

```bash
docker compose build --no-cache && docker compose up -d --force-recreate
```

> ⚠️ **No ejecutes `docker compose pull` si compilas desde código fuente:** `pull` descarga las imágenes precompiladas de GHCR y **sobrescribe** las que acabas de compilar localmente.
>
> - `build --no-cache` compila `./backend` y `./frontend` desde tu carpeta local y deja las imágenes con la misma etiqueta del `compose.yaml`. `--force-recreate` obliga a reemplazar los contenedores en ejecución por los recién compilados.
> - Para asegurarte de no descargar nunca de GHCR por accidente en un entorno con código modificado, puedes usar `docker compose up -d --build --pull never` o definir `AZKIN_IMAGE_REGISTRY=local` en tu `.env` (así solo usará tags `local/azkin-*` compilados en ese servidor).
> - Si solo modificaste una parte, puedes reconstruir solo ese servicio: `docker compose build --no-cache backend && docker compose up -d --force-recreate backend` (o `frontend`).
> - Una imagen construida localmente informa la versión de `backend/package.json`; tras varias compilaciones locales, limpia capas huérfanas con `docker image prune -f`. Para volver a usar las imágenes oficiales de GHCR: quita `AZKIN_IMAGE_REGISTRY=local` (si lo pusiste) y ejecuta `docker compose pull && docker compose up -d`.

Contenedores resultantes: `azkin-front` y `azkin-back` (nombres estáticos, no generados por
Compose), más `azkin-data-init`, que queda detenido después de su paso.

**Verificar que arrancó correctamente:**

```bash
# Backend responde y expone la versión desplegada
curl http://localhost:3000/health
# -> {"status":"ok","version":"2.0.0"}

# Frontend (Nginx) sirve la SPA
curl -sI http://localhost/ | head -1
# -> HTTP/1.1 200 OK
```

Abre `http://localhost` (o el puerto que hayas puesto en `AZKIN_FRONTEND_PORT`) e inicia sesión
con `AZKIN_FIRST_ADMIN_EMAIL` / `AZKIN_FIRST_ADMIN_PASSWORD`.

**Persistencia de datos:** la base vive en `./data/sqlite/azkin.db` (más sus archivos `-wal` y
`-shm`), un *bind mount* directo en el host (no un volumen con nombre): los datos sobreviven a
`docker compose down` e incluso a `docker compose down -v`, ya que no hay volumen que borrar. El
backend tiene el sistema de archivos en solo lectura salvo esa carpeta.

**Logs:**

```bash
docker compose logs -f backend    # o frontend
```

**Detener:**

```bash
docker compose down
```

---

## 5. Desarrollo local (hot-reload)

Usa el compose alternativo `compose.dev.yaml`, que monta el código fuente como volumen y recarga
automáticamente ante cambios (backend con `tsx watch`, frontend con `ng serve`):

```bash
docker compose -f compose.dev.yaml build --no-cache && docker compose -f compose.dev.yaml up
```

- Backend: `http://localhost:3000` (o `AZKIN_BACK_PORT`).
- Frontend: `http://localhost:4200` (o `AZKIN_FRONTEND_PORT`, que en este compose por defecto es
  `4200`, no `80` como en producción).
- Base de datos: `backend/data/azkin.db`, montada junto con el código y separada de
  `./data/sqlite` de producción, así que los datos de dev y prod nunca se mezclan. Para empezar de
  cero, detén el stack y borra `backend/data/`.
- En Windows/macOS el hot-reload usa *polling* de archivos (`CHOKIDAR_USEPOLLING=true`), ya
  activado en el compose — necesario porque los bind mounts de Docker Desktop no siempre
  propagan eventos `inotify` nativos.

**Diferencia clave vs. producción:** en dev, el frontend corre con el dev-server de Angular
(`ng serve`) dentro del contenedor, no con el build de Nginx — por eso no hay proxy de `/api/`
integrado; ver [`frontend/README.md`](../frontend/README.md#desarrollo) para el detalle de cómo
acceder al backend desde el dev-server.

**Reiniciar node_modules del contenedor** (si cambiaste dependencias y el volumen quedó
desactualizado):

```bash
docker compose -f compose.dev.yaml down
docker volume rm azkin_frontend_node_modules   # el backend reinstala en cada build
docker compose -f compose.dev.yaml build --no-cache && docker compose -f compose.dev.yaml up
```

---

## 6. HTTPS (terminado en nginx)

Azkin **no** sirve HTTPS él mismo — el backend eliminó su listener HTTPS nativo (antes
configurable desde `/settings`) porque publicarlo directo al host reabría el mismo riesgo que
[AZ-055](../ISSUES.md) ya cerró para el puerto plano (evadir el rate limiter falsificando
`X-Forwarded-For`), y en Docker Desktop (Windows/Mac, no Linux nativo) no hay forma de exponer ese
puerto sin publicarlo explícitamente a todas las interfaces. La forma soportada de servir HTTPS es
terminarlo en `nginx` (el contenedor `frontend`), delante de todo — igual que ya hace con el
puerto 80.

Esto es opcional: si no lo necesitas, no hace falta tocar nada (el stack funciona igual de bien
por HTTP plano en el puerto `80`, protegido por el resto de tu infraestructura de red).

**Para activarlo:**

1. Consigue tu certificado (`fullchain.pem` o `.crt`) y tu clave privada (`privkey.pem` o `.key`)
   — de una CA real (Let's Encrypt, tu CA interna) o autofirmado para pruebas. Guárdalos en una
   carpeta del servidor que **no** sea la del repo, ej. `/etc/azkin/certs/`.
2. Monta esa carpeta como volumen de solo lectura en el servicio `frontend` de tu copia local de
   `compose.yaml`:
   ```yaml
     frontend:
       # ...
       volumes:
         - /etc/azkin/certs:/etc/nginx/certs:ro
       ports:
         - "${AZKIN_FRONTEND_PORT:-80}:80"
         - "443:443"
   ```
3. Agrega un `server {}` para 443 en `frontend/nginx/default.conf.template` (puedes duplicar el
   bloque existente y ajustarlo; conserva los `include` de cabeceras), por ejemplo:
   ```nginx
   server {
       listen 443 ssl;
       server_name ${AZKIN_SERVER_NAME};
       include /etc/nginx/azkin/security-headers.conf;
       ssl_certificate     /etc/nginx/certs/fullchain.pem;
       ssl_certificate_key /etc/nginx/certs/privkey.pem;

       root /usr/share/nginx/html;
       index index.html;

       location / {
           try_files $uri $uri/ /index.html;
       }
       location /api/ {
           proxy_pass         http://backend:3000;
           proxy_http_version 1.1;
           proxy_set_header   Host              $host;
           proxy_set_header   X-Real-IP         $remote_addr;
           proxy_set_header   X-Forwarded-For   $remote_addr;
           proxy_set_header   X-Forwarded-Proto $scheme;
       }
       location /socket.io/ {
           proxy_pass         http://backend:3000;
           proxy_http_version 1.1;
           proxy_set_header   Upgrade    $http_upgrade;
           proxy_set_header   Connection "upgrade";
           proxy_set_header   Host       $host;
           proxy_cache_bypass $http_upgrade;
       }
   }
   ```
   (opcional: agrega un `server { listen 80; return 301 https://$host$request_uri; }` para forzar
   HTTPS, en vez del bloque HTTP existente).
4. Reconstruye y recrea solo el frontend: `docker compose build frontend && docker compose up -d frontend`.

El backend no necesita ningún cambio — sigue sin publicar ningún puerto propio (§1/§12), nginx es
quien termina TLS y le habla por HTTP interno dentro de `azkin-network`, como ya hace hoy.

### Detrás de otro proxy o CDN (Traefik, Caddy, Cloudflare, un balanceador)

Si el TLS lo termina otro equipo delante de nginx, decláralo en `AZKIN_TRUSTED_PROXIES` (IPs o
rangos CIDR separados por comas, ej. `172.16.0.0/12` para otro contenedor de Docker, o los rangos
publicados de Cloudflare). Solo de esas direcciones nginx acepta `X-Forwarded-For` (la IP real del
cliente, que usan el límite de intentos y la auditoría) y `X-Forwarded-Proto` (de él depende que la
cookie de sesión salga con `Secure` y que se envíe HSTS). Sin la variable, nginx se considera el
borde y esas cabeceras se ignoran: un cliente no puede hacerse pasar por otra IP ni simular HTTPS.

`AZKIN_SERVER_NAME` fija el dominio que atiende nginx (por defecto `_`, cualquiera).

---

## 7. Actualizar a una nueva versión

Lee primero las notas de la versión en [Releases](https://github.com/athomo001/azkin/releases) o
en [`CHANGELOG.md`](../CHANGELOG.md): la sección «Actualizar desde…» indica las acciones manuales
(por ejemplo, variables nuevas en el `.env`).

**Con imágenes publicadas:** cambia `AZKIN_VERSION` en el `.env` a la versión nueva (o déjala en
`1.6`/`latest`) y:

```bash
docker compose pull && docker compose up -d
```

Para volver a la versión anterior, restaura su valor de `AZKIN_VERSION` y repite el comando.
Antes de un salto de versión mayor, respalda `./data/sqlite` (§8): una versión nueva puede migrar
datos que la anterior ya no lea. Si la versión nueva trae cambios en `compose.yaml`, descárgalo de
nuevo (§2).

**Construyendo en el servidor desde código fuente** (sin `docker compose pull` — usa tus cambios locales o de tu rama aunque no tengan release en GHCR):

```bash
git pull                                                                  # omítelo si probaste cambios locales sin subir
docker compose build --no-cache && docker compose up -d --force-recreate  # o -f compose.dev.yaml en desarrollo
```

> Si ejecutas `docker compose pull` después de compilar o con cambios locales sin publicar, volverás a bajar la última imagen compilada en GHCR y perderás tus cambios en el contenedor.

La versión desplegada se ve en `/health` y en la pantalla de login. Para confirmar que los contenedores usan la imagen recién compilada localmente, revisa la fecha de creación con `docker compose images`.

**Desde 1.x (MongoDB):** no basta con `pull` y `up`; sigue §7b.

---

## 7b. Actualizar de 1.x a 2.0 (MongoDB → SQLite)

Azkin 2.0 guarda todo en SQLite. Los datos de 1.x (monitores, usuarios, canales, historial de 30
días, federación) se copian una sola vez con la herramienta de migración, que viene en la imagen
2.0 del backend y se ejecuta con `compose.migrate.yaml`.

- La herramienta **nunca escribe en MongoDB**: si algo falla, `./data/mongodb` queda intacto y la
  instancia puede seguir en 1.x.
- Antes de dar la base por buena verifica conteos por tabla, heartbeats por monitor, uptime de
  24 h, disponibilidad de 30 días, una muestra campo a campo, que los secretos se descifren con la
  clave actual y la integridad de SQLite. Si algo no cuadra, no deja ninguna base.
- Las sesiones abiertas se conservan: nadie tiene que volver a iniciar sesión.
- Desde 1.x se actualiza **siempre pasando por 2.0.x**: la herramienta se retira en 2.1.0.

**Antes del corte:**

1. Respaldo de Mongo fuera de `data/` y copia del `.env`:
   ```bash
   docker compose exec -T azkin-db sh -c 'mongodump --quiet --username "$MONGO_INITDB_ROOT_USERNAME" \
     --password "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin --archive' > azkin-1x.archive
   cp .env .env.1x
   ```
2. Guarda el `compose.yaml` 1.x como `compose.1x.yaml` (para volver atrás) y descarga los archivos
   de 2.0: `compose.yaml` y `compose.migrate.yaml` (§2), o `git pull` si usas el repositorio.
3. **No borres** del `.env` las variables `AZKIN_MONGO_*`: `compose.migrate.yaml` las usa para
   leer Mongo, y mientras sigan ahí el backend 2.0 se niega a arrancar sin la base migrada.
   Agrega `AZKIN_DB_BACKUP_KEEP` si quieres un valor distinto de 7.
4. Espacio libre: al menos 3 veces lo que ocupa `./data/mongodb`.
5. Prueba en seco con 1.x corriendo (no la interrumpe; solo lee). Primero baja la imagen 2.0:
   si el servidor ya tenía una imagen con esa etiqueta (por ejemplo `latest` de 1.x), `run` la usa
   tal cual y falla con `Cannot find module '/app/dist/scripts/migrate-mongo-to-sqlite.js'`.
   ```bash
   export AZKIN_VERSION=2.0.0
   docker compose -f compose.migrate.yaml pull azkin-migrate
   docker compose -f compose.migrate.yaml run --rm azkin-migrate --dry-run
   ```
   El aviso «Found orphan containers (azkin-front, azkin-back…)» es normal: son los contenedores
   de 1.x. **No uses `--remove-orphans`**, porque los borraría.
   Debe terminar en «Prueba en seco correcta» con todos los chequeos en ✓. Anota cuánto tardó:
   es lo que durará el corte. El informe queda en `data/sqlite/migration-report.json`.
6. Si la instancia está federada, avisa a los administradores de las otras: durante el corte
   aparecerá «sin reportar» unos minutos.

**Corte** (con `AZKIN_VERSION=2.0.0` en el `.env`):

```bash
docker compose pull                                              # imágenes 2.0
docker compose stop backend frontend                             # deja de escribir en Mongo
docker compose -f compose.migrate.yaml run --rm azkin-migrate    # copia + verificación
docker compose -f compose.migrate.yaml down                      # apaga Mongo
docker compose up -d                                             # 2.0 con SQLite
```

Si `run` termina con error, no sigas: Mongo no se tocó y `docker compose -f compose.1x.yaml up -d`
devuelve la instancia a 1.x. El motivo queda en la salida y en `data/sqlite/migration-report.json`.
Correr la migración otra vez es seguro: si la base ya está migrada, no hace nada.

**Después del corte:**

- Revisa `data/sqlite/migration-report.json` (qué se copió y qué se omitió: heartbeats de más de
  30 días, de monitores borrados, sesiones vencidas…).
- Inicia sesión y revisa el dashboard, el historial de un monitor y un informe; espera a que
  lleguen chequeos nuevos.
- Federación: la instancia vuelve a sincronizar con sus pares en el siguiente ciclo (≤ 2 min).
- Conserva `./data/mongodb` y `azkin-1x.archive` mientras uses 2.0.x. Las variables
  `AZKIN_MONGO_*` del `.env` pueden quedarse: con la base ya migrada no tienen efecto.

**Volver atrás** (durante 2.0.x):

```bash
docker compose down
AZKIN_VERSION=1.6.0 docker compose -f compose.1x.yaml up -d
```

La instancia vuelve al estado del momento del corte: se pierde lo ocurrido en 2.0 desde entonces
(heartbeats, cambios de configuración). Los heartbeats federados se recuperan solos desde los
pares. Renombra `data/sqlite` en vez de borrarlo si quieres reintentar después.

---

## 8. Respaldo y restauración

Dos mecanismos, no confundir:

- **Copia de la base (completa):** el backend hace una copia diaria de la base en
  `./data/sqlite/backups/azkin-AAAAMMDD.db` (a las 03:41, hora UTC dentro del contenedor) y conserva las últimas
  `AZKIN_DB_BACKUP_KEEP` (7 por defecto). Esas copias son consistentes y se pueden llevar a otro
  servidor tal cual. **No copies `azkin.db` a mano con el backend corriendo**: faltarían los
  cambios que aún están en `azkin.db-wal`. Para una copia en el momento, usa una de las diarias,
  detén el stack (`docker compose down`) y copia `./data/sqlite` entero, o usa
  `sqlite3 data/sqlite/azkin.db ".backup copia.db"`.
  Para restaurar: con el stack detenido, reemplaza `azkin.db` por la copia y borra
  `azkin.db-wal` y `azkin.db-shm`.
- **Respaldo funcional (monitores/config, vía la app):** `/settings` → pestaña **Respaldos**
  genera/restaura backups JSON de monitores y configuración, e importa monitores masivamente vía
  CSV — ver [`docs/ARCHITECTURE.md`](./ARCHITECTURE.md) y el `CHANGELOG.md`. Este
  mecanismo no incluye heartbeats históricos (se conservan 30 días en la base, por diseño).

> **⚠️ Un backup completo es una bóveda de credenciales.** El JSON generado por
> "Respaldo completo" incluye el `passwordHash` de **todos** los Admins y Viewers de la instancia,
> la clave privada TLS (cifrada en reposo, pero exportada igual) y los secretos de canales de
> notificación (`webhookUrl`/`botToken`/`smtpPassword`) **en texto plano** — a diferencia de la API
> normal, que siempre los enmascara. Cualquier cuenta Admin puede generar y descargar cualquier
> backup, sin aislamiento entre Admins (mismo modelo que ya aplica al pool de monitores, ver
> `spec/03-modelo-datos.md` §8). Trata el archivo descargado con el mismo cuidado que el acceso
> directo a la base o al `.env`: no lo subas a un repositorio, un chat, o un storage compartido sin
> cifrar.

---

## 8b. Rotar `AZKIN_JWT_SECRET` o fijar `AZKIN_TLS_ENCRYPTION_KEY`

Si ya tienes datos guardados (canales de notificación, monitores con credenciales, instancias federadas, respaldos) y vas a **fijar `AZKIN_TLS_ENCRYPTION_KEY` por primera vez** (cuando antes estaba vacía y se derivaba de `AZKIN_JWT_SECRET`), **rotar `AZKIN_TLS_ENCRYPTION_KEY`** o **rotar `AZKIN_JWT_SECRET`** sin clave independiente, usa el comando de re-cifrado para migrar los secretos guardados en la base sin perder los vínculos, ni volver a configurar los canales ni a enrolar:

1. Respalda la base (ver §8) y anota el secreto anterior (`AZKIN_JWT_SECRET` o `AZKIN_TLS_ENCRYPTION_KEY` anterior).
2. Actualiza `.env` con el valor nuevo (`AZKIN_TLS_ENCRYPTION_KEY` y/o `AZKIN_JWT_SECRET`) y recrea el backend:
   ```bash
   docker compose up -d backend
   ```
3. Ejecuta el re-cifrado dentro del contenedor (usa `-e` para no dejar el secreto anterior en el historial de shell):
   - Si antes `AZKIN_TLS_ENCRYPTION_KEY` estaba vacía (derivada del JWT anterior):
     ```bash
     docker compose exec -e AZKIN_OLD_JWT_SECRET="<jwt-anterior>" backend \
       node dist/scripts/reencrypt-federation.js --dry-run
     docker compose exec -e AZKIN_OLD_JWT_SECRET="<jwt-anterior>" backend \
       node dist/scripts/reencrypt-federation.js
     ```
   - Si antes ya tenías una `AZKIN_TLS_ENCRYPTION_KEY` explícita y la rotaste:
     ```bash
     docker compose exec -e AZKIN_OLD_TLS_ENCRYPTION_KEY="<clave-anterior-64-hex>" backend \
       node dist/scripts/reencrypt-federation.js
     ```

El comando es **idempotente** (si un registro ya usa la clave nueva, lo omite sin fallar) y registra la acción en auditoría (`FEDERATION_SECRETS_REENCRYPTED`). Usa `--help` para ver todas las opciones.

---

## 9. Problemas frecuentes

| Síntoma | Causa probable | Solución |
|---|---|---|
| `port is already allocated` al hacer `up` | Otro proceso usa `80` en el host, o descomentaste el puerto opcional del backend (`3000`) y choca con otra cosa | Cambia `AZKIN_FRONTEND_PORT` en `.env` (el `ports:` del backend en `compose.yaml` está comentado por defecto — ver fila de abajo, así que por defecto no reserva ningún puerto del host) |
| El backend se detiene con «No existe la base SQLite … y AZKIN_MONGO_URI sigue definida» | El `.env` todavía tiene `AZKIN_MONGO_APP_PASSWORD` (instalación 1.x) y la base SQLite no existe: falta migrar | Sigue [§7b](#7b-actualizar-de-1x-a-20-mongodb--sqlite). Si es una instalación nueva, comenta las variables `AZKIN_MONGO_*` del `.env` |
| El backend no arranca con `SQLITE_CANTOPEN`, `EACCES` o `attempt to write a readonly database` | `./data/sqlite` no es escribible para el uid 1000 (lo creaste a mano como root, o lo restauraste con otro dueño) | `docker compose up -d` vuelve a correr `azkin-data-init`, que corrige el dueño. A mano: `sudo chown -R 1000:1000 data/sqlite` |
| `database is locked` en el log | Otra cosa tiene abierta la base (un `sqlite3` interactivo, una copia en curso) o la carpeta está en un disco de red | Cierra el otro proceso. La base debe estar en disco local, nunca NFS/SMB |
| No puedo llegar al backend en `AZKIN_BACK_PORT` (3000 plano) ni desde el propio servidor ni desde otra máquina | Es el comportamiento esperado: en producción (`compose.yaml`) ese puerto específico **no se publica por defecto** — `azkin-back` y `azkin-front` se hablan entre sí por nombre de servicio dentro de `azkin-network` (nginx → `http://backend:3000`), y eso nunca requiere publicar nada al host. Si tu único punto de entrada real es el frontend, no hay nada que arreglar. | Si de verdad necesitas llegar al backend plano sin pasar por nginx (depuración directa, un scraper de Prometheus externo), descomenta esa línea de `ports:` del servicio `backend` en tu copia local de `compose.yaml` — queda enlazada a `127.0.0.1` (no a todas las interfaces), para no abrir una vía de evadir el rate limiter con `X-Forwarded-For` falsificado |
| No aparece ningún Admin para iniciar sesión | `AZKIN_FIRST_ADMIN_*` se definió después de que la tabla de usuarios ya tenía datos (el seeder no se re-ejecuta) | Crea el primer Admin manualmente o restaura desde un respaldo; el auto-bootstrap solo corre una vez, con la base vacía |
| `/metrics` responde 401/403 siempre | No configuraste ni Basic Auth (`AZKIN_PROMETHEUS_USER`+`_PASS`) ni `AZKIN_PROMETHEUS_API_KEY` | Es el comportamiento esperado (fail-closed, sin credenciales por defecto) — define al menos uno de los dos esquemas |
| CORS bloqueado en el navegador | `AZKIN_CORS_ORIGIN` no incluye el origen real del frontend | Debe ser un valor explícito (o `*` en desarrollo); reinicia el backend tras cambiarlo |
| El frontend en dev (`compose.dev.yaml`) no llega a la API | El dev-server de Angular no incluye el proxy de Nginx que sí existe en el build de producción | Ver [`frontend/README.md`](../frontend/README.md#desarrollo) |
| Un monitor marca **caído** un servicio que corre en el mismo servidor que Azkin, aunque respondes bien con `curl` desde el host | El contenedor `azkin-back` no siempre puede alcanzar la IP LAN del servidor (depende del firewall/red del host) | Nada que hacer manualmente en el monitor — Azkin lo detecta y reintenta solo, ver [§10](#10-monitorear-servicios-en-el-mismo-servidor). Si sigue marcando caído, es el firewall del host, no Azkin (mismo §10) |
| Un monitor con un **dominio interno corporativo** como target marca caído con mensaje `getaddrinfo ENOTFOUND <dominio>` / `queryA ENOTFOUND`, aunque el dominio carga bien en tu navegador | El servidor Docker (no el contenedor) no tiene ruta al DNS interno que resuelve ese dominio — ver [§11](#11-resolución-de-dominios-internos-dns-corporativo) | Configurar el DNS interno correcto en `compose.yaml` (§11) |
| Compilé cambios locales (o bajé código sin publicar aún) pero el contenedor sigue mostrando la versión anterior / de GHCR | Se ejecutó `docker compose pull` (que descarga la imagen remota y pisa la local) o Docker reutilizó caché/contenedores anteriores | **No ejecutes `pull`**: usa `docker compose build --no-cache && docker compose up -d --force-recreate` (o fija `AZKIN_IMAGE_REGISTRY=local` en `.env` para evitar descargas de GHCR) |

---

## 10. Monitorear servicios en el mismo servidor

Un monitor cuyo target sea un servicio que corre en la **misma máquina física** que Azkin (otro
contenedor suelto, otro `docker compose`, o un proceso nativo fuera de Docker) puede fallar al
usar la IP LAN del servidor como target (ej. `https://10.0.100.13:4300`) — un contenedor no
siempre puede alcanzar la IP del host que lo aloja, dependiendo del firewall/red configurados ahí.
El síntoma típico: el monitor se ve `CAÍDO` en Azkin, pero `curl` desde el propio servidor
responde bien.

**Esto ya se resuelve automáticamente, sin configurar nada en el monitor.** Los checkers HTTP,
Puerto TCP y Ping detectan este caso puntual (IP privada del target + error de conexión, no una
respuesta real del servicio) y reintentan una sola vez contra el hostname portable
`host.docker.internal` (`extra_hosts: host.docker.internal:host-gateway` en `compose.yaml` /
`compose.dev.yaml`, que Docker resuelve a la IP del host desde dentro del contenedor) **antes** de
declarar el monitor caído — quien configura el monitor solo pone la IP/dominio real del servicio,
igual que con cualquier otro target. Si el fallback tuvo que usarse, el estado del monitor lo dice
explícitamente en su mensaje (ej. `200 OK (vía host.docker.internal: ... no alcanzable
directamente desde el contenedor)`), para que quede claro en una auditoría por qué está "arriba".

Este fallback es deliberadamente conservador para no enmascarar caídas reales de servicios que sí
son remotos: solo se activa para IPs **privadas** (rangos `10.0.0.0/8`, `172.16.0.0/12`,
`192.168.0.0/16`, `127.0.0.0/8`) — nunca para un dominio público — y solo ante errores de
**conexión** (`ECONNREFUSED`/`ETIMEDOUT`/`ENETUNREACH`/`EHOSTUNREACH`), nunca ante una respuesta
HTTP real del servidor (un 404 o 500 reales nunca disparan el fallback).

**Si el target es un dominio/hostname** (no una IP privada literal) que resuelve al propio
servidor — ej. `https://mi-servicio-interno.miempresa.com:4300` — la detección automática no
puede inferir por sí sola que es "el mismo servidor". Para ese caso, al crear o editar el monitor
(tipo HTTP, Ping o Puerto TCP) marca el checkbox **"Este objetivo vive en el mismo servidor que
Azkin"**: aparece una leyenda explicando qué hace, y el fallback a `host.docker.internal` se activa
igual que con una IP privada, sin importar qué resuelva ese dominio.

**Si aun así el monitor sigue caído:** significa que el firewall del host bloquea también el
tráfico desde la subred de Docker hacia ese puerto por la ruta del gateway (común en servidores
endurecidos que solo permiten tráfico desde subredes específicas — por ejemplo, si otro stack en
el mismo servidor necesitó fijar su propia subred con `networks.<red>.ipam.config.subnet` para que
el firewall lo dejara pasar). En ese caso la solución es del firewall del servidor, no de Azkin:
agrega una regla que permita tráfico entrante desde la subred de `azkin-network` hacia el puerto
del servicio objetivo. Para ver esa subred:

```bash
docker network inspect azkin_azkin-network --format '{{(index .IPAM.Config 0).Subnet}}'
```

---

## 11. Resolución de dominios internos (DNS corporativo)

**Síntoma:** un monitor HTTP/Ping/Puerto cuyo target es un **dominio interno corporativo** (ej.
`wiki.miempresa.corp`, `certvault.miempresa.corp`) marca **caído** en Azkin, pero el dominio carga
perfectamente en tu navegador. El mensaje de la revisión (columna "Mensaje" en el detalle del
monitor, o el heartbeat en el log) dice algo como:

```text
getaddrinfo ENOTFOUND wiki.miempresa.corp
```

o, si lo revisas directo en el contenedor:

```text
Error: queryA ENOTFOUND wiki.miempresa.corp
```

**Esto es un problema de DNS, no de red ni de firewall** — y es distinto del caso del [§10](#10-monitorear-servicios-en-el-mismo-servidor):
el fallback automático a `host.docker.internal` (incluido el checkbox "Este objetivo vive en el
mismo servidor que Azkin") **solo se activa ante errores de conexión** (`ECONNREFUSED`/`ETIMEDOUT`/
`ENETUNREACH`/`EHOSTUNREACH`), nunca ante un fallo de resolución de nombre (`ENOTFOUND`). Marcar ese
checkbox no soluciona este caso.

**Causa típica:** tu PC/navegador resuelve `*.miempresa.corp` porque está en la red corporativa (o
conectado por VPN) y usa el DNS interno de la empresa. El **servidor Linux donde corre Docker**
puede tener una configuración de DNS distinta — a veces prefiere un DNS público (`8.8.8.8`) sobre
el interno, o directamente no tiene el DNS interno configurado — y ese DNS público, lógicamente, no
conoce dominios internos de tu empresa.

### Diagnóstico

1. **Lo más rápido** — revisa el mensaje de la última revisión del monitor en el propio dashboard
   de Azkin (ver arriba): si dice `ENOTFOUND`, ya confirmaste que es DNS sin tocar la terminal.
2. Confírmalo dentro del contenedor:
   ```bash
   docker exec -it azkin-back sh
   nslookup wiki.miempresa.corp
   ```
   Si responde `NXDOMAIN`, el contenedor no puede resolver el dominio con el DNS que está usando.
3. Confirma que **el host** (no el contenedor) tampoco lo resuelve con su DNS por defecto:
   ```bash
   resolvectl status          # systemd-resolved: qué servidores DNS usa cada interfaz de red
   resolvectl query wiki.miempresa.corp
   ```
   `resolvectl status` lista, por interfaz de red, los servidores DNS configurados (ej. `Current
   DNS Server: 8.8.8.8` / `DNS Servers: 192.168.50.10 8.8.8.8`). Si hay una IP privada en esa lista
   que no es la que está "current", es la candidata a ser el DNS interno real.
4. Prueba esa IP privada directamente:
   ```bash
   nslookup wiki.miempresa.corp 192.168.50.10
   ```
   Si ahí **sí** resuelve (te devuelve una IP interna, ej. `10.20.30.40`), encontraste el DNS
   interno correcto y confirmaste la causa raíz.

### Solución

Configura ese DNS interno directamente en el servicio `backend` de `compose.yaml` (y
`compose.dev.yaml` si usas ese flujo), con el DNS público como segunda opción para que los
monitores con targets públicos sigan resolviendo normalmente:

```yaml
services:
  backend:
    # ...resto de la configuración existente...
    dns:
      - 192.168.50.10   # DNS interno corporativo (el que confirmaste en el paso 4)
      - 8.8.8.8          # fallback público, para targets que no son internos
```

Aplica el cambio con:

```bash
docker compose up -d backend
```

Esto le dice al proxy DNS embebido de Docker (dentro del contenedor) que use directamente esos
servidores, sin depender de cómo esté configurado el DNS del host — el contenedor vuelve a resolver
dominios internos igual que tu navegador.

---

## 12. Requisitos de red (puertos y protocolos)

Lista pensada para pedirle al área de Redes exactamente lo que hay que abrir — separada en lo que
debe llegar **hacia** el servidor donde corre Azkin (entrada) y lo que Azkin necesita poder alcanzar
**desde** ese servidor (salida) para que el motor de monitoreo y las notificaciones funcionen.

### Entrada (hacia el servidor Azkin)

| Puerto | Protocolo | Variable | ¿Quién lo necesita? |
|---|---|---|---|
| 80 (o el que definas) | TCP (HTTP) | `AZKIN_FRONTEND_PORT` | **Obligatorio.** Es el único puerto que necesita cualquier usuario con navegador — Nginx sirve la SPA y hace de proxy interno hacia el backend para `/api/*` y `/socket.io/*` (WebSockets), así que todo el tráfico de usuario normal (UI, API, tiempo real) entra por acá. Si federas esta instancia con otras (ver `ISSUES.md`, AZ-049), el sondeo entre pares también entra por este mismo puerto — no hay un puerto dedicado a federación. |
| 3000 (o el que definas) | TCP (HTTP) | `AZKIN_BACK_PORT` | **Ni siquiera publicado por defecto en producción.** El bloque `ports:` del servicio `backend` viene comentado en `compose.yaml` — `azkin-front`/`azkin-back` se hablan por nombre de servicio dentro de `azkin-network`, sin necesitar ningún puerto publicado al host. Solo descomentalo (queda enlazado a `127.0.0.1`, no a todas las interfaces) si necesitas llegar sin pasar por nginx — ej. un scraper de Prometheus externo. Exponerlo a todas las interfaces permite evadir el rate limiter anti fuerza-bruta falsificando `X-Forwarded-For`. |
| 443 (opcional) | TCP (HTTPS) | — | Solo si terminas HTTPS en nginx (ver [§6](#6-https-terminado-en-nginx)) — no es un puerto que Azkin publique por defecto, lo agregas tú en tu copia local de `compose.yaml` junto con el certificado. |

### Salida (desde el servidor Azkin hacia internet/red interna)

El motor de monitoreo necesita alcanzar cada objetivo que le pidas vigilar, y cada canal de alerta
que configures. Qué protocolos/puertos exactos dependen de qué tipos de monitor y canales uses:

| Protocolo / Puerto | Para qué | Tipo de monitor / canal |
|---|---|---|
| TCP 80/443 (o el puerto propio de cada sitio) | HTTP(S) saliente hacia cada objetivo | Monitor **HTTP/HTTPS** |
| ICMP (echo request/reply) | Ping saliente | Monitor **Ping** |
| TCP o UDP (el puerto y protocolo que configures por monitor, `portProtocol`) | Conexión/datagrama saliente hacia el puerto vigilado (ej. 22 SSH, 3389 RDP, 445 SMB) | Monitor **Puerto (TCP/UDP)** |
| UDP/TCP 53 | Consultas DNS — al servidor configurado en el monitor (`dnsResolver`, obligatorio) | Monitor **DNS Resolver**, la Herramienta de Diagnóstico DNS del navbar, y resolución de nombres en general para el resto de los monitores |
| UDP 161 (o el puerto que configures, `snmpPort`) | Consultas SNMP v1/v2c/v3 | Monitor **SNMP** |
| TCP 587/465/25 (según cómo configures el canal) | Envío de correo SMTP saliente | Canal de notificación **Email**, y el **SMTP de Aplicación** (recuperación de contraseña, `/settings` → Sistema) |
| TCP 443 (HTTPS saliente) | Llamadas a la API del servicio | Canales **Slack**, **Discord**, **Telegram** y **Webhook genérico** (cada uno llama a su propia URL vía HTTPS — `hooks.slack.com`, `discord.com`, `api.telegram.org`, o el host que definas en un webhook) |
| TCP 443 (HTTPS saliente) | Consulta de CVEs y del diccionario CPE (`services.nvd.nist.gov`), de ENISA EUVD (`euvdservices.enisa.europa.eu`, si se activa) y del catálogo KEV (`www.cisa.gov`, una vez al día), más la URL de OpenCTI si se configura | **Alertas de CVE** (Ajustes → Seguridad (CVE)); sin salida solo mientras estén apagadas. La detección de versiones usa los mismos destinos que los monitores HTTP/SNMP y, para recursos estáticos, los CDN conocidos que la página ya carga |
| El mismo puerto de entrada del par (80/443 u otro que hayan definido) | Sondeo periódico saliente hacia cada instancia federada | Ver `ISSUES.md`, AZ-049. El tráfico es bidireccional: cada instancia federada abre conexión hacia sus pares y también recibe la de ellos, hasta un máximo de 5 instancias federadas por decisión de alcance, no por límite técnico. No hay un puerto propio de federación: viaja por el mismo puerto que cada instancia ya usa para su API/frontend. |

Ninguno de los anteriores requiere que abras un puerto de **entrada** más allá de los ya listados
en la tabla de arriba — son conexiones que el backend inicia hacia afuera (o, en el caso de
federación, hacia el mismo puerto de entrada que el par ya tiene abierto); el firewall del
servidor no necesita reglas adicionales para esto.

**Requisito adicional si usas federación:** los relojes de las instancias federadas deben estar
razonablemente sincronizados (NTP) — el mecanismo de recuperación de historial tras un corte de
red depende de comparar timestamps en UTC entre instancias.

**Casos especiales ya documentados en detalle en este mismo archivo:**
- Si un monitor apunta a un servicio en el **mismo servidor físico** que Azkin y falla por
  inalcanzable pese a estar arriba, ver §10 (`host.docker.internal`) — es un problema de red
  interna del host/Docker, no del firewall perimetral.
- Si tus monitores apuntan a **dominios internos** que un DNS público no resuelve (ej. `*.corp`,
  `*.local`), ver §11 — hay que decirle al contenedor qué DNS interno usar.

## 13. Ver también

- [README raíz](../README.md) — resumen del proyecto y stack.
- [`docs/ARCHITECTURE.md`](./ARCHITECTURE.md) — arquitectura, autenticación, API pública, y §14
  (federación de instancias, ver `ISSUES.md` AZ-049).
- [`docs/api-publica.md`](./api-publica.md) — integración externa por API Key.
- [`docs/publicacion-versiones.md`](./publicacion-versiones.md) — cómo se versiona y publica cada imagen.
- [`backend/README.md`](../backend/README.md) — desarrollo del backend fuera de Docker.
- [`frontend/README.md`](../frontend/README.md) — desarrollo del frontend fuera de Docker.
