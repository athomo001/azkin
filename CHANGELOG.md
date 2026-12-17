# Changelog

Todos los cambios notables de **Azkin** se documentan aquí.

El formato se basa en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y sigue [Versionado Semántico](https://semver.org/lang/es/).

## [Unreleased]

## [2.6.0] - 2026-12-17

## [2.5.1] - 2026-12-16

## [2.5.0] - 2026-12-16

## [2.4.0] - 2026-12-14

## [2.3.0] - 2026-12-14

## [2.2.0] - 2026-12-13

## [2.1.0] - 2026-12-13

### Added

- Canales Email: opción «Usar el SMTP de la aplicación» para no repetir host, usuario y contraseña en cada canal. Toma el SMTP de Ajustes → Sistema al momento de enviar, así que sigue sus cambios. Un canal nuevo la trae marcada si ese SMTP ya está configurado. El canal del que sale el SMTP de aplicación sigue necesitando servidor propio, y no se puede elegir como fuente uno que use esta opción.
- Resumen de Seguridad (CVE): cuenta regresiva en horas y minutos para la próxima descarga de CVEs y la próxima revisión de sitios. Al hacer clic se pide confirmación para forzarla, y mientras corre se ve una animación con el tiempo transcurrido (y el avance «n de N» en los sitios). Al terminar avisa cuántos hallazgos quedaron abiertos.

### Fixed

- Los CVE bajo el umbral no se guardaban, así que «Bajo el umbral» y «Todos los CVEs abiertos registrados» quedaban siempre en 0. Ahora se guarda todo lo que se encuentra de severidad baja en adelante (los informativos, 0.0, no), como hallazgo abierto y sin aviso; si después NVD le sube la puntuación sobre el umbral, avisa como uno nuevo. La pestaña Hallazgos los muestra por defecto. Al actualizar, cada componente vuelve a revisar su historial una vez (20 productos por revisión) para traer los que antes se descartaban, sin repetir los avisos ya enviados.
- Los CVE siguen la versión de cada sitio: cuando la detección ve software nuevo o una versión distinta (o el Admin cambia un componente), se cruza al momento en vez de esperar la próxima revisión. Lo que ya no aplica a la versión nueva se resuelve y lo que sigue aplicando no se vuelve a avisar. Antes, un componente que dejaba de poder contrastarse (pasaba a sugerencia o se quedaba sin CPE) dejaba sus CVE abiertos para siempre; ahora se resuelven.
- En modo «NVD principal + EUVD respaldo», con NVD funcionando, los hallazgos no traían el código europeo: la carga inicial de cada producto ahora también lo pide a ENISA EUVD (solo el código; los CVE siguen saliendo de NVD), para verlo junto al CVE en las tablas.
- La descarga de CVEs no respetaba «cada X horas»: corría a horas fijas del reloj en la zona del servidor (con 12 h, a las 00:07 y 12:07, aunque la última hubiera sido hace una hora) y forzarla no movía la siguiente. Ahora la siguiente va a X horas de la última, también si fue forzada.
- Un registro con un identificador mal formado que mande NVD o EUVD se salta y deja aviso en el log, en vez de cortar la revisión completa.

### Changed

- «Revisar todos los sitios» ya no los encola de a 10 por minuto: los revisa todos al momento (de a 3 a la vez) y al terminar corre la revisión de CVEs, así los hallazgos de lo detectado aparecen sin esperar la próxima revisión programada. No se puede lanzar una revisión de sitios o de CVEs mientras otra igual sigue corriendo.

## [2.0.1] - 2026-12-13

## [2.0.0] - 2026-12-13

### Actualizar desde 1.x

- **BREAKING CHANGE:** la base pasa de MongoDB a SQLite y los datos se migran una sola vez con `compose.migrate.yaml` antes de levantar 2.0. Pasos completos (respaldo, prueba en seco, corte y vuelta atrás) en `docs/instalacion-docker.md` §7b.
- No borrar las variables `AZKIN_MONGO_*` del `.env` antes de migrar: las usa la migración, y mientras estén el backend 2.0 no arranca sin la base migrada (en vez de arrancar vacío).
- La base queda en `data/sqlite`. `data/mongodb` no se toca: conservarlo mientras se use 2.0.x para poder volver a 1.x.
- Desde 1.x se actualiza siempre pasando por 2.0.x: la herramienta de migración se retira en 2.1.0.
- Las alertas de CVE llegan apagadas: se activan en Ajustes → Seguridad (CVE), donde también se carga (opcional) la API key de NVD para consultarlo más rápido. No llevan variables nuevas en el `.env`. Si el servidor filtra la salida a internet, ver los destinos nuevos en `docs/instalacion-docker.md` §12.

### Added

- Base de la persistencia en SQLite para Azkin 2.0: acceso con `node:sqlite` (WAL, sentencias preparadas, transacciones anidadas), migraciones de esquema numeradas con el esquema inicial de las 21 colecciones, IDs compatibles con los de MongoDB, purga de lo vencido por tandas, mantenimiento diario y copia diaria de la base con retención. Variables nuevas `AZKIN_SQLITE_PATH` y `AZKIN_DB_BACKUP_KEEP` (spec 10, etapa 1).
- Repositorios SQLite para todas las colecciones: mismo comportamiento que los de MongoDB, con las operaciones atómicas (rotación de sesión, consumo de tokens, contador de intentos, reclamo de informes) resueltas con un solo `UPDATE`/`DELETE … RETURNING` o una transacción. El resumen del dashboard y el informe de disponibilidad salen en una sola consulta para todos los monitores (spec 10, etapa 2).
- Herramienta `migrate-mongo-to-sqlite` para pasar una instalación 1.x a 2.0: copia los datos de MongoDB a SQLite sin escribir en Mongo, deja afuera lo vencido y los heartbeats de monitores borrados, y verifica antes de dar la base por buena (conteos por tabla, heartbeats por monitor, uptime de 24 h, disponibilidad de 30 días, una muestra campo a campo, que los secretos se descifren con la clave actual y la integridad de SQLite). Si algo no cuadra no deja ninguna base. Es idempotente, tiene `--dry-run` y escribe un informe JSON. La CI la prueba contra un MongoDB real en un job propio; el resto de la suite ya no necesita Mongo (spec 10, etapa 4). Tests de contrato comprueban que, con los mismos datos, 2.0 responde a la federación y a la API de lectura (monitores, estadísticas, informes) exactamente lo mismo que 1.6.0, con respuestas grabadas de un 1.6.0 real.
- `compose.migrate.yaml` para el corte de 1.x a 2.0: levanta el MongoDB de 1.6.0 (el mismo contenedor si la instancia sigue corriendo) y el servicio de un solo uso `azkin-migrate`, que corre la herramienta con la imagen 2.0. Admite `--dry-run` con 1.x en marcha (spec 10, etapa 6).
- **Alertas de CVE** (spec 11), apagadas por defecto y solo para Admins:
  - **Inventario pasivo** de lo que corre en cada monitor HTTP y SNMP: catálogo propio de 73 reglas (`fingerprint-rules.json`: cabeceras, meta, `?ver=`, rutas de 7 CDNs, banners, cookies, `sysDescr`), lectura de la página y de hasta 20 recursos con `Range` dentro de la política de salida, y traducción a CPE con el diccionario de NVD (incluye plugins y temas de WordPress). La detección corre repartida en el intervalo (24 h por defecto, de a 10 monitores y 3 a la vez) y concilia lo detectado con el inventario: cambios de versión con historial, deriva en los confirmados y `gone` a las 3 corridas sin verlo. Altas manuales, confirmar o ignorar componentes y heredar el inventario de otro monitor del mismo host.
  - **Revisión de CVEs** cada 2 h por defecto contra NVD (ventana con 15 min de solape, tramos de 7 días si hubo atraso, reintentos, API key opcional) y una carga inicial del historial de cada producto nuevo con una alerta resumen. Cruce de versiones con los cuatro operadores de rango de NVD y umbral (9.0 por defecto) sobre la puntuación más alta entre CVSS 4.0, 3.1 y 3.0.
  - **ENISA EUVD** como fuente europea, de respaldo de NVD (`fallback`) o en paralelo (`both`): en paralelo solo suma a lo de NVD su código `EUVD-…`, KEV y EPSS, sin reemplazar la puntuación ni repetir el aviso. Los CVE sin alias se guardan con su ID `EUVD-…`.
  - **Escalamiento:** catálogo KEV de CISA (una vez al día) y OpenCTI en modo `enrichment` (KEV, EPSS y su puntuación si es más alta), con prueba de conexión desde el panel.
  - **Avisos:** correo siempre (al correo global de alertas o a una lista propia) y evento nuevo `CVE_CRITICAL` en los canales de cada monitor, con plantilla propia; una alerta por CVE con todos sus monitores y una segunda si entra en KEV o cruza el umbral.
  - **Hallazgos** con estados `open`, `acknowledged`, `ignored` (con motivo) y `resolved`; se resuelven solos cuando la versión sale del rango afectado y se reabren si vuelve a aplicar.
  - **Panel `/security`** con pestañas Resumen, Hallazgos, Inventario y Por sitio, contador en la barra de navegación, tarjeta en el resumen del Dashboard y un cajón «Vulnerabilidades y CVEs» en el detalle de cada monitor HTTP/SNMP. Los ajustes viven en Ajustes → Seguridad (CVE).
  - Opción **«Omitir análisis CVE»** por monitor (sitios de terceros que solo interesa vigilar por disponibilidad), también en la edición masiva de grupo, la exportación/importación de activos y los respaldos. Al activarla se deja de detectar y sus hallazgos pasan a resueltos; al quitarla, la próxima revisión los vuelve a evaluar.
  - Los respaldos incluyen la configuración de CVE y los componentes confirmados o ignorados. La API key de NVD y el token de OpenCTI se guardan cifrados y entran en la rotación de clave.
  - Migraciones `002-vulnerabilities.sql` a `005-finding-euvd-id.sql`. Toda la configuración, incluida la API key de NVD, se hace desde la interfaz. Salida a `services.nvd.nist.gov`, `euvdservices.enisa.europa.eu` y `www.cisa.gov`, solo con las alertas encendidas.

### Changed

- El backend guarda todo en SQLite (`AZKIN_SQLITE_PATH`) en vez de MongoDB: aplica el esquema al arrancar, purga lo vencido cada 5 minutos, hace mantenimiento y copia de la base cada día, y la cierra ordenadamente al apagarse. Si no existe la base y `AZKIN_MONGO_URI` sigue definida, no arranca: la instancia viene de 1.x y primero hay que migrar los datos. `AZKIN_MONGO_URI` pasa a ser opcional. Los scripts `reencrypt-federation` y `unlock-sponsor` reciben `--db-path` en lugar de `--mongo-uri` (spec 10, etapa 3; el compose y la herramienta de migración llegan en etapas siguientes).
- `compose.yaml` y `compose.dev.yaml` sin MongoDB: se quitan `azkin-db` y `azkin-db-init`. La base vive en `./data/sqlite` (bind mount), que el servicio de un solo uso `azkin-data-init` deja escribible para el backend; el resto del sistema de archivos del backend sigue en solo lectura. En desarrollo, la base queda en `backend/data/`. Variable nueva `AZKIN_DB_BACKUP_KEEP` en el compose (spec 10, etapa 6).
- Documentación de instalación, README y arquitectura actualizadas para SQLite, con la guía «Actualizar de 1.x a 2.0» y cómo copiar y restaurar la base.
- Dependencias al día sin cambios de comportamiento: backend con helmet 9, p-limit 7, bcryptjs 3 (sigue validando los hashes existentes), dotenv 18 (sin el mensaje que imprime al arrancar), ping 1 y menores (express-rate-limit se importa con su export nombrado, sin el aviso de deprecación de 8.7.6); frontend con menores. Imágenes base con Node 24.24, nginx 1.31.11 y MongoDB 8.3.18.
- Frontend en Angular 22 (con angular-eslint 22), TypeScript 6.0 en backend y frontend, y Vitest 5. Todos los componentes usan `ChangeDetectionStrategy.OnPush` (el default de Angular 22), con la regla de angular-eslint que lo exige encendida, y se quitó `$safeNavigationMigration()`. El backend compila con `module: node20` en lugar de la resolución `node10`, que TypeScript 6 da por obsoleta; la salida sigue siendo CommonJS.

### Fixed

- Importar un archivo que no es un respaldo de Azkin, o un respaldo sin la sección de monitores, devolvía un error interno («input.monitors is not iterable»). Ahora un respaldo sin monitores se importa igual, y un archivo sin ninguna sección se rechaza con un mensaje claro. El contenido de los respaldos cifrados también se valida después de descifrarlo.
- Correcciones de la auditoría QA de 2.0 (QA-063 a QA-079) sobre las alertas de CVE, antes de publicarlas:
  - Restaurar un respaldo rompía la pantalla al mostrar el resultado; ahora muestra el resumen de vulnerabilidades y actualiza el contador (QA-063).
  - «Por sitio» volvía al monitor del enlace al elegir otro y podía mostrar el inventario del anterior (QA-064, QA-070).
  - En modo `both`, ENISA EUVD pisaba la puntuación y la descripción de NVD y repetía el aviso (QA-065).
  - EUVD cortaba en silencio las búsquedas con muchos resultados y daba la ventana por revisada; ahora pide día por día, acota por fabricante o falla sin avanzar (QA-066). Sus fechas sin zona se leen como UTC (QA-067), una cota `n/a` ya no se toma como versión (QA-074) y, como respaldo de NVD, arranca desde donde quedó NVD (QA-075).
  - Quitar «Omitir análisis CVE» no volvía a evaluar los hallazgos resueltos, y los monitores omitidos seguían contando en el resumen. La importación de activos y de respaldos ahora aplica el cambio igual que la edición (QA-068, QA-069).
  - La edición masiva de grupo no ofrecía «Omitir análisis CVE» y el grupo abierto no se actualizaba al guardar (QA-071).
  - Resumen fallaba con dos monitores del mismo nombre en un CVE (QA-072); `/security` y `/settings` no respondían a cambios de la URL con la ruta abierta (QA-073).
  - Cajón CVE del Dashboard: error visible con reintento, enlace al CVE o EUVD, umbral con un decimal y datos al día al cambiar de sitio (QA-076). Hallazgos aplica el umbral solo a los abiertos y colorea la puntuación por severidad (QA-077).
  - El formulario de monitor dejaba el flag guardado al cambiar a un tipo sin análisis CVE; alta manual y heredar quedan deshabilitados en monitores omitidos; los errores de respaldo muestran el mensaje del servidor (QA-078). Textos de seguridad traducidos (QA-079).

### Removed

- Mongoose y los repositorios, esquemas y tests de integración de MongoDB.
- La advertencia de arranque por la contraseña de ejemplo de MongoDB (el backend ya no se conecta a Mongo).

### Security

- `ws` forzado a 8.23 o superior (llegaba una versión vulnerable a través de `socket.io-client`, solo en tests). Los archivos `.env.*` no se versionan, salvo `.env.example`.

## [1.6.0] - 2026-12-03

### Actualizar desde 1.5.1

- **Obligatorio:** definir `AZKIN_MONGO_APP_PASSWORD` en el `.env` antes de `docker compose up`. Sin ella el compose se detiene con un mensaje que la nombra. El servicio `azkin-db-init` crea el usuario de la aplicación también en instalaciones que ya tienen datos.
- **Detrás de otro proxy o CDN que termina TLS:** declarar sus IPs o rangos en `AZKIN_TRUSTED_PROXIES`. Sin esa variable, nginx ya no acepta `X-Forwarded-For`/`X-Forwarded-Proto`: las cookies de sesión pierden `Secure` y el límite por IP pasa a ver la IP del proxy.
- Al primer arranque se cifran los secretos que estaban en claro en la base. Conviene fijar `AZKIN_TLS_ENCRYPTION_KEY` antes de actualizar (ver `docs/instalacion-docker.md` §8b).
- Los respaldos descargados piden una frase de paso. Los archivos de versiones anteriores, sin cifrar, se siguen importando.
- `compose.yaml` usa por defecto las imágenes publicadas en GHCR: `docker compose pull && docker compose up -d`. `AZKIN_VERSION` ahora elige qué versión se ejecuta (`latest` por defecto; en producción conviene fijar una, ej. `1.6.0`). Quien construye en el servidor sigue con `docker compose build`.

### Added

- Bloqueo por cuenta ante fuerza bruta: tras 4 intentos fallidos la cuenta espera 1 minuto, y la espera se duplica hasta 15 minutos. Responde 429 con `Retry-After`. Un correo de recuperación cada 2 minutos por dirección (QA-046).
- Cifrado en reposo (AES-256-GCM) de webhooks y tokens de canales, contraseña SMTP, credenciales SNMP, cabeceras HTTP de monitores y respaldos guardados. `reencrypt-federation` los re-cifra al rotar la clave (QA-044).
- Respaldos descargados cifrados con frase de paso (scrypt + AES-256-GCM, mínimo 12 caracteres) (QA-044).
- Política de salida para monitores, webhooks y federación: siempre se bloquea la metadata de la nube, link-local y rangos reservados. Variables `AZKIN_EGRESS_BLOCK_INTERNAL`, `AZKIN_EGRESS_BLOCK_PRIVATE` y `AZKIN_EGRESS_BLOCKED_CIDRS` (QA-040).
- Sesiones en base de datos con rotación del refresh token y detección de reuso; el logout las invalida en el acto. Nuevo botón «Cerrar sesión en los demás dispositivos» en el perfil (QA-041).
- Retención de auditoría configurable con `AZKIN_AUDIT_RETENTION_DAYS` (180 días por defecto; 0 = sin límite) (QA-051).
- Variables `AZKIN_SMTP_*` disponibles en Docker (QA-061). `AZKIN_SERVER_NAME`, `AZKIN_TRUSTED_PROXIES`, `AZKIN_DB_MEM_LIMIT`, `AZKIN_BACKEND_MEM_LIMIT`, `AZKIN_BACKEND_CPUS` y `AZKIN_VERSION` en compose (QA-052, QA-053).
- `HEALTHCHECK` en las imágenes del backend y del frontend (QA-060).
- Imágenes publicadas en GHCR (`ghcr.io/athomo001/azkin-backend` y `azkin-frontend`, amd64; en ARM se construyen localmente) con versionado automático: `main` publica `X.Y.Z` con tag, GitHub Release y notas del CHANGELOG; `develop` publica versiones de prueba `X.Y.Z-dev.N` como pre-release. Guía en `docs/publicacion-versiones.md`; `docs/instalacion-docker.md` cubre la instalación con las imágenes y la construcción local (QA-062).
- CI en GitHub Actions para cada push y pull request: lint, typecheck, tests con MongoDB, build, `pnpm audit` y Trivy sobre las imágenes. Dependabot para npm, Docker y Actions (QA-055).

### Changed

- El backend se conecta a MongoDB con un usuario `readWrite` limitado a la base `azkin`, no con root (QA-047).
- Política de contraseñas: mínimo 12 caracteres para administradores y 8 para viewers, máximo 72 bytes (QA-050).
- Toda ruta de escritura se valida con un schema; los arreglos tienen un tope de 1.000 elementos y los `:id` se validan como ObjectId (QA-049).
- nginx: `connect-src 'self'`, `Permissions-Policy`, gzip y cache inmutable de estáticos con hash (QA-052).
- Contenedores con límites de memoria, CPU y procesos, rotación de logs, `no-new-privileges`; backend con sistema de archivos de solo lectura; imágenes base fijadas por digest; runtime sin pnpm (QA-053, QA-060).
- Apagado ordenado: se detienen los chequeos, se cierran los sockets, el HTTP y MongoDB, con salida forzada a los 8 s. Una promesa rechazada sin manejar se registra en vez de pasar desapercibida (QA-048).
- Backend: ESLint (`pnpm lint`) y typecheck de los tests (`pnpm typecheck:test`); los dobles de prueba quedaban desalineados con sus interfaces sin que nadie lo notara. Sin `any` en el código de producción; hash SHA-256 y comparación en tiempo constante en un solo módulo (antes, siete copias) (QA-058).
- Frontend: ESLint con angular-eslint (`pnpm lint`, también sobre las plantillas), sin `any` (tipos para el historial, el resumen de grupo, los eventos en vivo, las trazas de debug y los gráficos), salidas `close`/`cancel` renombradas a `closed`/`cancelled` para no chocar con eventos nativos del DOM, y la plantilla del dashboard en su propio archivo (QA-058).
- Frontend: `pnpm test` ahora corre (Vitest; antes `ng test` no arrancaba) con tests de sesión, interceptor, guards, política de contraseñas y formulario de monitores (QA-056).
- Tiempo real: cada heartbeat se emite una sola vez a rooms por monitor, grupo o «todos», en vez de recorrer cada socket conectado para decidir a quién enviarlo. Mismo resultado de permisos, verificado contra Socket.IO real (QA-057).
- Textos de la interfaz, correos, `compose.yaml`, `.env.example` y documentación unificados a «tú» (antes mezclaban voseo y tuteo) (QA-059).
- Código: cabecera de licencia SPDX en cada archivo en lugar de la línea de autor; comentarios reducidos al porqué actual, sin IDs de tickets ni historia de cambios (QA-059).

### Fixed

- Webhooks, federación y monitores keyword sin timeout ni tope de tamaño; las respuestas de pares se validan, y la sincronización se pagina de a 5.000 latidos (QA-045).
- Dos registros simultáneos en una instalación nueva podían crear dos primeros administradores (QA-042).
- Un token de recuperación podía usarse dos veces en peticiones concurrentes (QA-043).
- `AZKIN_SMTP_SECURE=false` se interpretaba como `true` (QA-040).
- El gráfico de `/group/:nombre` salía siempre vacío: leía campos que el backend no envía. Ahora dibuja el historial de cada monitor del grupo (QA-058).
- Los eventos que llegan en vivo a la tabla bajo el gráfico traen el tipo de fallo (`errorCode`) y la marca de debug, igual que al recargar (QA-058).
- Modos temáticos: en una sesión TV/Kiosko los personajes quedaban quietos si el equipo de la pantalla tenía desactivadas las animaciones del sistema (Windows en «mejor rendimiento», escritorio remoto), porque el navegador lo informa como «menos movimiento». Las sesiones TV/Kiosko ya no aplican esa preferencia; las sesiones normales la siguen respetando.
- Modo debug: las trazas guardaban el resultado pero no el detalle (DNS, conexiones, error de red, log tipo `curl -v`), porque el registro de checkers no pasaba la opción `debug`. Afectaba a los chequeos programados y a «Probar ahora».
- Análisis de debug: si ningún chequeo del período llegó a conectar (timeout, rechazo o sin ruta), lo atribuye a la red (firewall del equipo, ruta o VLAN, subred de Docker) con el comando para probar desde el servidor, en vez de diagnosticar «saturación» y recomendar más reintentos o un intervalo mayor, que no lo arreglan.

### Security

- Dependencias de producción sin vulnerabilidades críticas ni altas: backend 60 → 0, frontend 11 → 0 (QA-039).
- El intento de login con un identificador inexistente queda enmascarado en la auditoría (QA-051).
- `frontend/.pnpm-store` deja de versionarse; `.env*` excluido de los contextos de build de Docker (QA-054).
- Las imágenes aplican los parches de Alpine al construirse y el backend ya no incluye `npm` ni `corepack` en ejecución: 0 vulnerabilidades altas o críticas con corrección disponible (QA-055).

## [1.5.1] - 2026-12-01

### Added

- **Modo debug por monitor (QA-036):** toggle «Modo debug (diagnóstico)» en el formulario del monitor (1 h / 36 h / 7 días / sin límite). En debug el monitor se chequea igual pero no envía alertas, no cuenta en el uptime, informes ni en los paneles de incidencias/estado de grupo, y cada chequeo guarda una traza detallada (DNS, conexiones abiertas, HTTP con redirecciones hop-a-hop y cabeceras en bruto, log cronológico verbose estilo `curl -v`, 2 KB de body, certificado TLS, cadena de error, decisión del motor y alerta que se habría enviado) en `monitor_debug_traces` (15 días, tope 100.000 por monitor). Nueva pestaña **Ajustes → Debug** con estadísticas, gráfico de tiempos por etapa, errores agrupados, resumen automático, recomendaciones aplicables, exportación JSON/NDJSON/CSV/ZIP y borrado por rango. Todo queda auditado.
- **Modos temáticos — carrera continua sobre las curvas (QA-038):** los personajes animados ya no quedan apilados en el borde derecho; recorren su curva real en bucle continuo (tanto en grupo como en detalle de monitor) con velocidades distintas y modulación suave para adelantarse de forma orgánica, respetando `prefers-reduced-motion`, pausa en pestaña oculta y toggles de leyenda.
- **«Probar ahora» y código de error estructurado (QA-035):** chequeo único con detalle por etapa y sugerencia; cada heartbeat lleva `errorCode` (DNS, CONN_REFUSED, CONN_RESET, TIMEOUT, TLS_SELF_SIGNED, HTTP_5XX…). La tabla de eventos muestra el motivo completo, etiquetas (reintento, vía host.docker.internal, ISP Outage) y filtro por tipo de fallo. Endpoint `GET /api/v1/stats/monitor/:id/flapping` y tarjeta «Caídas cortas (24 h)» en el detalle del monitor (transiciones, fallos, recuperados en reintento y motivo más frecuente).
- **Endpoint push (QA-020):** `GET/POST /api/v1/push/:pushToken` con rate limit; la URL se muestra en el formulario del monitor.
- **Informes a la hora exacta y en la zona horaria del informe (QA-001/002):** frecuencias diaria, semanal, mensual y cada X días; `lastError` visible, recuperación de envíos atrasados (≤60 min) y reclamo atómico contra duplicados (QA-006/007/008).

### Changed

- **Sesiones:** cambiar o resetear la contraseña cierra todas las sesiones de la cuenta (`tokenVersion`, QA-004); rol y permisos se leen de la BD en cada request (QA-018); las sesiones TV usan access token normal y solo el refresh dura 1 año.
- **Tiempo real:** cada Viewer recibe solo los heartbeats de los monitores que tiene permitidos; el socket se revalida cada 60 s (QA-017).
- **Reintentos (PENDING)** se muestran como «VERIFICANDO» y no como caída (QA-037), y no restan uptime (QA-034).
- **Purgar instancia** exige la contraseña actual y deja registro `INSTANCE_PURGED` (QA-021).
- **nginx:** CSP completa, HSTS cuando hay HTTPS, `X-Forwarded-Proto` respetado (QA-026).

### Fixed

- **Falso UP en equipos de LAN** por el reintento vía host.docker.internal (QA-016); conexiones HTTP sin cerrar en iLO/XCC/Proxmox (QA-031); el motivo real ya no se pierde tras «ISP Outage» (QA-032); el sondeo SSL ya no infla la latencia (QA-033).
- **Recuperación de contraseña:** avisa si no hay SMTP, audita los envíos fallidos, limpia el token de la URL y valida la política en el cliente (QA-003/009/011/012); el estado SMTP exige contraseña (QA-013).
- Una contraseña actual mal escrita ya no expulsa al usuario al login (400 en vez de 401).
- Importar respaldos grandes ya no falla con 413 (QA-025); importar un respaldo nunca bloquea a quien importa (QA-022).

### Security

- Viewers reciben cabeceras HTTP enmascaradas, sin `pushToken` ni credenciales en el target (QA-019); API keys dejan de funcionar si su admin está bloqueado, con rate limit por credencial (QA-023); herramientas DNS con resolver solo para Admin (QA-024); tiempos de respuesta parejos en login (QA-028); targets validados como host/IP (QA-029); la federación no sigue redirecciones (QA-030); warning de arranque si la clave de cifrado se deriva de `AZKIN_JWT_SECRET` y comando idempotente `node dist/scripts/reencrypt-federation.js` para re-cifrar secretos de federación al rotar claves (QA-027).

## [1.5.0] - 2026-08-24

### Added

- **El correo de recuperación de contraseña ahora es HTML con logo, y el flujo completo funciona aunque el backend no conozca su propia URL pública:** antes `forgot-password` mandaba solo texto plano con el link/token pelado, y si el backend no tenía configurada `AZKIN_APP_URL`, ese "link" ni siquiera era un link — y encima `/reset-password` solo aceptaba el token vía `?token=` en la URL, así que sin link no había ninguna forma de completar la recuperación. Ahora:
  - El correo siempre es HTML con el logo de Azkin inline (referenciado por `cid`, no base64 `data:` — Outlook de escritorio no renderiza `data:`) y `color-scheme: light only` para evitar que el modo oscuro automático de algunos clientes invierta los colores del botón y deje el texto ilegible. Si el backend conoce su URL pública, muestra un botón "Restablecer contraseña" (patrón "bulletproof button": tabla + `bgcolor`, sobrevive al motor Word de Outlook) con el link también visible en texto por si el botón falla. Si no la conoce, en vez de un link roto muestra el código en una caja destacada para copiar a mano.
  - `AZKIN_APP_URL` ya no es una variable aparte que haya que mantener sincronizada a mano: se deriva sola de `AZKIN_CORS_ORIGIN` cuando esta ya es un dominio real (no `*`). Si tampoco hay CORS real configurado, el backend loguea un warning explícito en el arranque en vez de degradar en silencio.
  - `/reset-password` ahora tiene un campo "Token de recuperación" editable (antes solo leía `?token=` y bloqueaba el formulario entero si faltaba), y `/forgot-password` agrega un link/botón "Ya tengo el código del correo →" hacia esa pantalla — sin esto, aunque el correo llegara perfecto, no había ninguna forma de llegar a la pantalla de completar el cambio sin un link clicable.

  El puerto `IMailer` gana soporte de `cid` en adjuntos; el logo se inyecta como `Buffer` desde `composition-root.ts` (cargado una sola vez), y un paso post-build (`backend/scripts/copy-assets.js`, agregado al `Dockerfile` de producción) copia el PNG a `dist/` ya que `tsc` no mueve binarios.

### Fixed

- **Las tarjetas del panel "Webs con incidencia ahora" eran ilegibles en tema oscuro:** `incidentTitleClass()`/`incidentTargetClass()` (`quick-stats-panel.ts`) fijaban el texto en `text-black`/`text-zinc-700`/`text-zinc-600` — colores pensados para un fondo claro que la tarjeta nunca tuvo, ya que usa fondos oscuros translúcidos (`bg-rose-500/10`, `bg-orange-500/10`, `bg-amber-500/10`). El texto quedaba casi invisible sobre esos fondos. Ahora usa `text-white`/`text-zinc-300`/`text-zinc-400`, consistentes con el resto del tema oscuro de la app.

## [1.4.1] - 2026-08-21

### Fixed

- **Guardar un canal de notificación podía fallar en silencio, sin ningún mensaje al hacer clic en "Actualizar"/"Crear Canal":** `onSaveChannel()` (`alerts-panel.ts`) llamaba a `notificationService.update()`/`.create()` con un `subscribe()` que solo definía `next`, sin `error` — si el backend rechazaba el guardado (por ejemplo, una plantilla de email sin asunto, que el schema de validación exige junto al cuerpo), la excepción quedaba como un error no controlado en la consola del navegador y el formulario se quedaba tal cual, dando la sensación de que el botón no hacía nada. Ahora ambos casos muestran un toast con el motivo real del rechazo; de paso, `extractApiErrorMessage()` deja de mostrar el genérico "Validation failed" y usa el mensaje específico de cada campo (ej. "La plantilla de email para el evento DOWN requiere un asunto").
- **El asunto y el cuerpo de la plantilla de mensaje aparecían vacíos al abrir "Editar Canal" o cambiar de evento, sin ninguna plantilla precargada para editar:** Azkin ya usaba una plantilla por defecto por tipo de evento (título + cuerpo con las variables disponibles) como respaldo al momento de enviar una alerta si el canal no tenía una guardada, pero el formulario nunca la consultaba — el admin no tenía forma de ver ese contenido por defecto ni de partir de él para personalizarlo. Ahora, al editar un canal o cambiar el evento seleccionado en el selector de plantilla, el asunto y el cuerpo se precargan con la plantilla por defecto si el evento no tiene una guardada; para canales de email con una plantilla guardada solo con cuerpo (sin asunto, la causa más común del primer bug de esta entrada), el asunto también se completa automáticamente con el título por defecto.

## [1.4.0] - 2026-08-19

### Added

- **Monitor de Puerto ahora soporta UDP, además de TCP (SSH, RDP, SMB, o cualquier servicio interno sin web, en un único tipo genérico):** el tipo "Port TCP" pasa a llamarse "Puerto (TCP/UDP)" y agrega un selector de protocolo junto al número de puerto (`portProtocol`, `tcp` por defecto — retrocompatible con los monitores existentes). TCP sigue validando con un handshake real (arriba/abajo confiable); UDP no tiene handshake, así que `port.checker.ts` manda un datagrama vacío y decide así: si llega cualquier respuesta, arriba; si el sistema operativo recibe un rechazo ICMP explícito (`ECONNREFUSED`), abajo con certeza; si no pasa nada dentro del timeout, se asume arriba (mismo criterio "open\|filtered" que usan los escáneres de puertos, porque UDP no permite mejor confirmación). El formulario muestra un aviso ámbar explicando esa limitación cuando se elige UDP.
- **Herramienta de Diagnóstico DNS en el navbar (ícono junto al selector de tema), disponible para cualquier rol logueado:** consulta puntual de resolución DNS (dominio → registro A/AAAA/CNAME/MX/TXT, con servidor DNS opcional a elección) y resolución reversa (IP → hostname), sin crear ni tocar monitores — pensada para revisar un DNS aislado al vuelo, interno o externo, sin pasar por el flujo de "Agregar Monitor". Nuevos endpoints `POST /api/v1/tools/dns-lookup` y `POST /api/v1/tools/dns-reverse`.

### Changed

- **El monitor "DNS Resolution" pasa a llamarse "Servidor DNS" y su chequeo ahora también valida alcance, no solo resolución:** antes el campo "Servidor DNS Resolver" era opcional — dejarlo vacío hacía que la consulta se resolviera contra el resolver del propio servidor de Azkin, sin validar nada del servidor DNS interno que se quería vigilar (bug de diseño silencioso: el monitor se creaba "exitosamente" pero no probaba lo que el usuario pensaba). Ahora la IP del servidor es el campo principal y obligatorio (ocupa el lugar de "Target" en la sección 1, igual que en Ping/Puerto), con el dominio de prueba (`example.com` por defecto — sin dependencia de ningún proveedor real, editable si el DNS es interno y no resuelve nombres de internet) relegado a "Configuración Avanzada (opcional)". Además, cuando la consulta falla, `dns.checker.ts` ahora suma un ping ICMP al propio servidor para distinguir en el mensaje "no responde nada" (host caído) de "responde pero la consulta falla igual" (servicio colgado) — el caso original que motivó este monitor. Toda la configuración específica del tipo elegido (HTTP/SNMP/Puerto/DNS) se reordenó para aparecer junta, inmediatamente después de Nombre+Tipo, en vez de mezclada entre las secciones genéricas de Temporizadores/Agrupación/Alertas.

### Fixed

- **Los colores de la leyenda de los gráficos de grupo (dashboard general y `/dashboard/group/:groupName`) no coincidían con el color real de cada línea:** las series solo fijaban `lineStyle.color`, pero ECharts pinta la leyenda y el punto de color del tooltip a partir de `itemStyle.color` — si no se especifica, cae a la paleta automática interna, independiente de la línea. Ahora ambos se fijan con el mismo color por monitor.
- **Una caída prolongada de la conexión WebSocket (ej. redeploy del backend) dejaba el dashboard congelado para siempre, sin ningún indicio visible:** `reconnectionAttempts: 5` hacía que socket.io-client se diera por vencido tras ~10 segundos de reintentos y no volviera a intentar conectar — los gráficos en tiempo real quedaban fijos en la hora de la última caída hasta que alguien recargaba la página a mano. Ahora reintenta sin límite y, al reconectar, resincroniza monitores, incidentes recientes y el historial del monitor/grupo visible (los heartbeats perdidos durante la caída no se recuperan solos con el próximo heartbeat que llegue).

## [1.3.1] - 2026-08-17

### Fixed

- **El diagnóstico de "caída de Internet local" (que suprime alertas DOWN para evitar falsos positivos cuando el propio servidor de Azkin pierde conectividad) podía dispararse por un hipo de DNS ajeno al monitor caído:** el chequeo de redundancia intentaba resolver `1.1.1.1` y `8.8.8.8` como si fueran nombres de dominio, pero `dns.resolve()` hace una consulta DNS real y no puede "resolver" un literal de IP — esas dos ramas fallaban siempre (`ENOTFOUND`), dejando la supuesta triple redundancia reducida a un solo punto de falla real: la resolución DNS de `google.com`. Si esa única consulta tenía un hipo momentáneo, Azkin asumía "se cayó tu Internet" y silenciaba la alerta DOWN de un monitor (típicamente uno de red interna) que en realidad sí estaba caído. Ahora usa los hostnames de esos mismos proveedores (`one.one.one.one` de Cloudflare, `dns.google` de Google) en vez de sus IPs, restaurando la redundancia real entre tres proveedores independientes.

## [1.3.0] - 2026-08-16

### Added

- **Modos Temáticos (reemplaza el easter egg "Modo NyanCat"):** el antiguo booleano fijo (un solo GIF hardcodeado) pasó a ser un sistema plug-in de temas — cada modo es simplemente una carpeta de GIFs en `assets/huevo/<id>/` (con `mode.json` opcional para nombre/emoji/color), descubierta en caliente por el backend sin necesidad de rebuild ni redeploy. Vienen 3 modos listos: `nyancat` (el clásico), `sonic` y `uma` (Uma Musume). El botón fijo 🐱 del navbar se reemplazó por un selector genérico que lista todos los modos habilitados + "Ninguno".
- **Sorteo de GIF por gráfico en vistas de grupo:** antes, con el modo activo, **todas** las series de un gráfico de grupo mostraban el mismo GIF repetido. Ahora cada monitor sortea un GIF distinto del modo activo (sin repetir hasta agotar el set disponible), priorizando mostrar el efecto en los monitores `DOWN`/`DEGRADADO` primero y limitando a 8 GIFs animados simultáneos por gráfico para no saturar el navegador en grupos grandes. Volver a elegir un modo desde el menú (incluso el mismo de antes) sortea una combinación nueva.
- **Administración de Modos Temáticos:** nueva pestaña en `/settings` para habilitar/deshabilitar modos globalmente (ej. ocultar un modo hasta que tenga contenido real), vía `GET/PUT /api/v1/theme-modes/admin[/settings]`.
- Detalle técnico completo en `spec/07-modos-tematicos.md`.

### Changed

- **`preferences.nyanCatMode` (booleano) reemplazado por `preferences.themeMode` (id de modo o `null`):** `PUT /api/v1/users/preferences` ahora recibe `{ themeMode }`. Los usuarios que tenían el modo NyanCat activo migran automáticamente a `themeMode: 'nyancat'` sin acción manual; los respaldos completos (`backup`/`import`) aceptan tanto el formato viejo como el nuevo.
- Los GIFs servidos en `/theme-assets` incluyen un parámetro de versión basado en la fecha de modificación del archivo, para que reemplazar un GIF ya publicado no quede invisible por el cacheo agresivo del navegador (`Cache-Control: immutable`).

## [1.2.7] - 2026-08-12

### Added

- **Duración en horas para ventanas de mantenimiento inmediatas, con auto-finalización:** hasta ahora una ventana "Inmediata" solo podía cerrarse a mano desde el listado — no había forma de decirle "termínate sola en N horas". El formulario ahora incluye un campo opcional "Duración (horas)" (con atajos de 1h/4h/8h/24h); al guardar, calcula `endAt` como *ahora + N horas*. El backend (`findActive()` del repositorio y el presenter de la API) ahora respeta ese `endAt` también en modo inmediato — antes lo ignoraba por completo y una ventana inmediata quedaba activa para siempre aunque tuviera una fecha de fin guardada. Dejar el campo vacío conserva el comportamiento anterior (cierre manual).

### Fixed

- **El formulario de "Editar ventana de mantenimiento" no mostraba fecha ni hora, incluso para ventanas programadas:** el bloque de modo/fechas estaba oculto por completo al editar, así que una ventana "Programada" no dejaba ver ni ajustar su inicio/fin sin recrearla desde cero. Ahora el modo se muestra (de solo lectura, no puede cambiarse tras crearla) y las fechas de inicio/fin se precargan editables con los valores reales de la ventana.
- **La advertencia "Sin alcance seleccionado" quedaba visible después de crear una ventana con éxito, dando a entender que había fallado:** el aviso se mostraba con solo mirar el alcance vacío, sin importar si el formulario era nuevo o recién se había reseteado tras un guardado exitoso — al crear una ventana, el formulario se limpia para la siguiente y ese estado vacío disparaba la misma advertencia roja. Ahora solo aparece después de intentar guardar sin alcance seleccionado.

## [1.2.6] - 2026-08-12

### Added

- **La documentación técnica ahora explica con claridad el ciclo real de revisión de páginas web:** `docs/ARCHITECTURE.md` incorpora diagramas de flujo y de secuencia, una explicación en palabras del ciclo de revisión HTTP y un ejemplo narrado paso a paso con una página pública de ejemplo. Queda explícito qué hace Azkin al revisar una web, qué datos calcula en cada etapa y cómo esos resultados llegan al gráfico de latencia del dashboard.
- **Panel global "Webs con incidencia ahora" en el dashboard general:** además de la vista de grupo, el panel principal (sin selección activa) ahora muestra un consolidado de servicios con incidencia de **todos los grupos** usando la misma lógica (`DOWN`, `DEGRADED`, `PENDING` en monitores activos). La lista es compacta, con altura acotada y scroll para escenarios con muchos incidentes, e incluye salto directo al detalle del monitor para diagnóstico rápido.
- **Vista TV ultra compacta para incidencias globales:** el bloque anterior se simplificó para mostrar **nombre del recurso + dirección + estado** por servicio en incidencia (sin texto extra de grupo, mensaje o timestamp), aumentando la densidad visual y evitando depender de interacción fina en pantallas de monitoreo continuas.
- **Prioridad explícita al título del recurso en alta densidad:** cuando hay muchas incidencias simultáneas, el panel compacto prioriza mantener visible el **nombre del recurso** junto al estado y oculta la dirección secundaria para conservar legibilidad operativa en TV.
- **Tarjetas de incidencia sin badge de estado (más compactas):** en el cuadro global de incidencias se eliminó el badge textual `DOWN/DEGRADED/PENDING` para ahorrar espacio; la severidad ahora se comunica por color del bloque (rojo/naranja/ámbar), manteniendo el título del recurso como dato principal.
- **Densidad adaptativa para pantallas TV:** el cuadro global de incidencias cambia automáticamente entre modo relajado y modo denso según volumen. Con pocas incidencias (hasta 4) aumenta tamaño de título y separación para lectura a distancia; con más incidencias vuelve a formato compacto para priorizar cobertura en pantalla.
- **Reactivación con verificación inmediata:** al reanudar un monitor pausado, el backend fuerza un beat inmediato en vez de esperar al siguiente intervalo. Eso evita el hueco donde una web ya caída podía reactivarse sin disparar el correo de alerta hasta minutos después.

### Changed

- **pnpm actualizado de 11.13.1 a 11.21.0:** se sube dentro de la misma línea estable 11.x (pnpm 12 sigue en release candidate) para incorporar los fixes acumulados desde 11.13.1. Actualizado en `packageManager` de `frontend/package.json` y en los cuatro Dockerfiles (`backend/Dockerfile`, `backend/Dockerfile.dev`, `frontend/Dockerfile`, `frontend/Dockerfile.dev`).
- **La caducidad de certificado SSL y dominio dejó de consultarse en cada intervalo corto de monitoreo HTTP:** el checker HTTP ahora cachea por 24 horas la metadata complementaria de SSL (`certExpiry`, `certExpiryAt`) y de dominio (`domainExpiry` vía RDAP), por host/dominio. Los checks periódicos siguen midiendo disponibilidad y latencia en cada ciclo, pero ya no repiten handshakes SSL ni consultas RDAP/WHOIS cada 20-30 segundos, reduciendo ruido, carga externa y riesgo de rate-limit o bloqueo por abuso.

### Fixed

- **El dashboard solo mostraba los días restantes del certificado SSL, pero no la fecha exacta de expiración:** ahora cada heartbeat persiste también `certExpiryAt`, el backend lo expone en la API y por Socket.io, y el detalle del monitor lo muestra junto a los días restantes. Esto evita tener que inferir manualmente la fecha real de vencimiento a partir del contador de días.

## [1.2.5] - 2026-08-11

### Fixed

- **El panel de detalle de un grupo marcaba "incidentes" pero no mostraba qué web o monitor estaba afectado sin revisar la grilla completa:** ahora la vista del grupo incluye un cajón expandible "Webs con incidencia ahora" que lista inmediatamente los servicios en `DOWN`, `DEGRADED` o `PENDING`, junto con su objetivo, último mensaje y hora del último chequeo, además de permitir saltar directo al detalle del monitor afectado.
- **Los contadores del dashboard contaban monitores pausados como caídos o pendientes:** el KPI general y los bloques del panel de resumen calculaban el estado solo por `status`, ignorando `isActive`, así que un monitor pausado con `DOWN`/`PENDING` seguía contabilizándose como incidente activo. Ahora los contadores de `DOWN`, `DEGRADED` y `PENDING` solo incluyen monitores activos, mientras que la cantidad total y los contadores de pausados siguen reflejando el estado real del monitor.
- **El estado del monitor/grupo no se refrescaba automáticamente tras un heartbeat, y el cajón de incidentes podía crecer sin límite en pantallas pequeñas:** al recibir un nuevo heartbeat, la selección activa se resincroiza desde el servicio para reflejar el último estado real del monitor y del grupo. Además, el listado de incidentes quedó acotado por altura con scroll vertical para que varias webs afectadas no desborden la vista ni hagan el panel imposible de usar.

## [1.2.4] - 2026-08-11

### Fixed

- **La "Última caída" se perdía cuando el servicio rebotaba UP/DOWN durante la reparación:** se agregó un latch de incidente que conserva la hora de la primera caída (`lastOutageStartedAt`) y no la reemplaza con rebotes intermedios; solo se libera cuando el monitor permanece en `UP` por una ventana estable de 1 hora. El dashboard ahora muestra esa marca temporal en la sección de métricas del detalle del monitor.

## [1.2.3] - 2026-08-11

### Fixed

- **Los correos de alerta quedaban sin registro de auditoría y el fallo quedaba invisible en el historial:** ahora `MultichannelNotifier` registra en el historial de auditoría cada intento de correo de alerta, con estado `NOTIFICATION_EMAIL_SENT` o `NOTIFICATION_EMAIL_FAILED`, junto con el canal, asunto, destinatarios y el motivo del fallo cuando aplica. El registro es no bloqueante: si la auditoría falla, el envío sigue su curso y el error queda solo en log.

## [1.2.2] - 2026-08-10

### Added

- **README bilingüe (ES/EN) y explicación del origen del nombre "Azkin":** nueva versión en inglés (`README.en.md`) enlazada desde la cabecera del README en español, y un bloque destacado explicando que "Azkin" viene del mapudungún *azkintun* (mirar hacia lo lejos, vigilar desde un mirador) — antes el nombre del proyecto no tenía ninguna explicación en el repo.

### Fixed

- **Los gráficos de latencia (ECharts) a veces se quedaban en blanco hasta recargar la página, aunque los datos siguieran actualizándose:** ninguno de los tres componentes que usan ECharts (gráfico principal de un monitor/grupo en `dashboard.ts`, el gráfico de "Latencia Histórica del Grupo" en `group-dashboard.ts`, y la "Comparativa Latencia Multi-Nodo" en `federated-comparison.ts`) tenía un `ResizeObserver` ni listener de `resize`. Si el contenedor todavía medía 0×0 en el instante exacto de `echarts.init()`/`setOption()` (layout aún no asentado tras una transición `@if`, navegación, o carga bajo presión), ECharts dibujaba el canvas en tamaño cero — los `setOption()` posteriores seguían aplicándose internamente (por eso el eje de tiempo y los valores del tooltip parecían "funcionar"), pero ninguna línea quedaba visible hasta un F5, que reinicializa todo con el layout ya completo. Ahora cada gráfico registra un `ResizeObserver` sobre su contenedor que fuerza un `resize()` apenas el layout se asienta. De paso, en `federated-comparison.ts` se corrigió un bug relacionado: el contenedor del gráfico vive bajo un `@if` que puede desmontarse si falla el refresh automático de 30s — al remontarse, Angular crea un `<div>` nuevo, pero la instancia de ECharts existente seguía apuntando al nodo viejo desconectado en vez de reinicializarse.

## [1.2.1] - 2026-08-03

> Esta versión se etiquetó y publicó el 3 de agosto, pero el trabajo se hizo en varias tandas
> entre el 19 de julio y esa fecha (no hubo un número de versión intermedio en `package.json` —
> todo se acumuló bajo `[Unreleased]` hasta hoy). Las entradas de abajo están agrupadas por la
> fecha real de los commits (reconstruida de `git log`), no por la fecha de esta publicación.

### 2026-07-19 – 2026-07-20

#### Added

- **Reutilizar un canal de notificación tipo Email como SMTP de aplicación:** el SMTP de aplicación (correo de recuperación de contraseña) y el SMTP de un canal de alerta tipo "Email" eran configuraciones completamente separadas — configurar correo saliente obligaba a repetir host/usuario/contraseña dos veces para lo mismo. Ahora, en `/settings` → **TLS/Sistema**, si existe al menos un canal de tipo Email, aparece un selector "Fuente del SMTP de aplicación": elegir uno reutiliza su configuración SMTP para la recuperación de contraseña (referencia viva — si luego editas el canal, el SMTP de aplicación sigue el cambio automáticamente, no es una copia); "Variables de entorno" revierte al comportamiento anterior (`AZKIN_SMTP_*`). Nuevos endpoints `GET`/`PUT /api/v1/system/smtp/channel`.
- **Tabla de "Revisiones recientes" bajo el gráfico de un monitor o grupo seleccionado, con exportación a CSV:** al seleccionar un monitor o un Monitor Group en el dashboard, ahora aparece una tabla bajo el gráfico de latencia con cada revisión individual (operativa o caída) de los últimos 30 minutos — estado, hora exacta, latencia y mensaje de error, igual que la bitácora de incidentes del dashboard general, pero acotada al monitor/grupo actual. Un selector de rango (6h/12h/24h/48h) más un botón "Exportar [rango] (CSV)" descarga por separado las revisiones de la ventana elegida (distinta a la tabla en pantalla, siempre acotada a los últimos 30 minutos). Nuevos endpoints `GET /api/v1/stats/monitor/:id/events` y `GET /api/v1/stats/groups/:groupName/events` (`durationMs` de 1 minuto a 48h), respetando los mismos permisos de Viewer que el resto de endpoints de estadísticas.
- **El "respaldo completo" ahora es realmente completo y atómico:** antes `POST /api/v1/backup` solo incluía monitores (exactamente lo mismo que ya cubría "Exportar Activos"), pese a llamarse respaldo completo — restaurarlo dejaba la instancia sin canales de notificación, sin cuentas admin/viewer y sin configuración TLS. Ahora un mismo snapshot incluye monitores, canales de notificación, cuentas (con su `passwordHash`, para poder restaurar logins) y la configuración TLS (con su clave privada cifrada) en un único archivo JSON versionado (`v2.0`). Restaurarlo (`POST /api/v1/backup/import`) hace upsert por sección (por email/username en cuentas, por nombre en canales) en vez de duplicar, y sigue aceptando un respaldo `v1.0` antiguo (solo monitores) sin fallar. **El archivo exportado pasa a ser un secreto** (contiene hashes de contraseña y la clave TLS cifrada) — la UI de `/settings` → **Respaldos** lo advierte explícitamente.
- **Botón "Eliminar" por respaldo guardado en `/settings` → Respaldos:** hasta ahora solo se podía "Descargar" cada respaldo persistido, sin forma de borrar los antiguos desde la UI (se acumulaban indefinidamente salvo usando la estrategia "Reemplazar"). Nuevo `DELETE /api/v1/backup/:id`, auditado, con confirmación explícita antes de ejecutarse.
- **Botón "Purgar instancia" (zona de peligro) en `/settings` → Respaldos:** borra permanentemente todos los monitores, canales de notificación, API keys, historial de auditoría, respaldos guardados y configuración TLS, además de todas las demás cuentas admin/viewer — conservando únicamente al admin identificado por `AZKIN_FIRST_ADMIN_EMAIL`/`AZKIN_FIRST_ADMIN_NAME` del `.env` actual. Pensado para dejar una instancia como recién instalada sin tener que borrar el volumen de Mongo a mano. La UI muestra de antemano qué cuenta se conservará (`GET /api/v1/backup/purge-preview`) y exige escribir la palabra "PURGAR" para habilitar el botón; si la cuenta con la que se ejecuta no es la conservada, cierra la sesión automáticamente al terminar. Irreversible: no crea un respaldo de seguridad antes de purgar.
- **Eliminación permanente de API Keys:** además de "Revocar" (invalida la key de inmediato pero la conserva en el listado), ahora existe "Eliminar" en `/settings` → pestaña **API**, que la borra por completo (`DELETE /api/v1/api-keys/:id/purge`). Acción auditada e irreversible, con confirmación explícita antes de ejecutarse.
- **Mostrar/ocultar contraseña en el login:** botón con ícono de ojo en el campo de contraseña de `/login`, igual que el resto de formularios de la industria — antes no había forma de verificar lo escrito antes de enviar el formulario.
- **Fallback automático a `host.docker.internal` en los checkers HTTP/Puerto/Ping:** monitorear un servicio que corre en el mismo servidor físico que Azkin podía marcar falsamente "caído" si su IP LAN no era alcanzable desde dentro del contenedor (depende del firewall/red del host) — un problema invisible para quien configura el monitor, que solo puso la IP real del servicio. Ahora, si el target es una IP privada (RFC 1918) y el error es de conexión (no una respuesta real del servicio), el checker reintenta una vez vía `host.docker.internal` antes de declarar el monitor caído, y lo deja explícito en el mensaje de estado si tuvo que usarlo. No aplica a dominios/IPs públicas ni a errores HTTP reales (4xx/5xx), para no enmascarar caídas genuinas. Ver [`docs/instalacion-docker.md`](docs/instalacion-docker.md) §10.
- **Checkbox "Este objetivo vive en el mismo servidor que Azkin" en el formulario de monitor (HTTP/Ping/Puerto):** cubre el caso en que el target del fallback automático de arriba es un **dominio/hostname** (no una IP privada literal) que resuelve al propio servidor — algo que la detección automática no puede inferir por sí sola. Al marcarlo, aparece una leyenda explicando qué hace y por qué, y el backend usa `host.docker.internal` como fallback aunque el target no sea una IP privada.
- **Checkbox "Ignorar validación de certificado SSL/TLS" en el formulario de monitor (HTTP):** el campo `ignoreTls` existía en el modelo de datos y viajaba al backend desde v1.0, pero no había ningún control en la UI para activarlo — imposible de usar sin editar la base de datos a mano. Con esto se soluciona monitorear por HTTPS un servicio con certificado autofirmado, vencido, o emitido por una CA interna que el navegador del usuario confía (vía política corporativa) pero que el contenedor de Azkin no.
- **Selección de canal de notificación más segura al crear un monitor:** antes, un monitor nuevo se guardaba sin ningún canal de alerta seleccionado por defecto — si el usuario no bajaba a marcar uno manualmente, el monitor quedaba mudo (nunca avisa) sin ningún aviso al respecto. Ahora, si existe **un único** canal activo, se preselecciona automáticamente; si existen **dos o más**, el formulario exige elegir al menos uno antes de guardar (mensaje explícito en vez de un guardado silencioso sin notificaciones). Monitores ya existentes no se ven afectados retroactivamente — deben editarse una vez para asociarles el canal.
- **Exportar/importar solo los monitores, sin el resto del respaldo (AZ-035):** a diferencia del respaldo completo (que incluye canales de notificación y otra configuración de la instancia), `GET /api/v1/monitors/export` descarga únicamente el arreglo de monitores configurados, listo para portar a otra instancia de Azkin. `POST /api/v1/monitors/import-assets` lo recibe de vuelta: ignora siempre `notificationIds`/`pushToken`/`id`/`userId` del archivo de origen (aunque estén presentes), asigna el admin que importa, regenera el `pushToken` de los monitores tipo `push`, y actualiza en vez de duplicar si ya existe un monitor con el mismo nombre y target — acumulando errores por activo inválido en vez de abortar el lote completo. Nueva sección "Exportar/Importar solo monitores (JSON)" en `/settings` → **Respaldos**, con soporte de arrastrar y soltar para importar.
- **Asignar/quitar un canal de notificación en varios monitores a la vez:** reemplazar un canal (eliminarlo y crear uno nuevo) ya no obliga a editar monitor por monitor para volver a vincularlo — en el modo "Seleccionar varios" del dashboard, junto al botón de borrado masivo, ahora hay un selector de canal con botones "+ Asignar" / "− Quitar" que aplican sobre todos los monitores marcados (`POST /api/v1/monitors/bulk-assign-notification`).
- **Pausar un canal de notificación sin editarlo ni desvincularlo de sus monitores:** el campo `isActive` de un canal ya existía en el backend y el notifier ya lo respetaba (un canal inactivo simplemente no se usa para enviar), pero no había ningún control en la UI para desactivarlo — quedaba fijo en `true` desde su creación. Ahora cada canal en `/settings` → **Canales de Alerta** tiene un botón "Pausar"/"Reactivar" inmediato, útil para silenciar alertas mientras se reconfiguran monitores en lote sin arriesgarse a perder la plantilla/configuración del canal.
- **Palabra clave y User-Agent personalizado en el formulario de monitor HTTP (AZ-036):** `keyword`, `keywordMethod` y `userAgent` existían en el modelo de datos y se enviaban en el payload de guardado desde antes, pero no había ningún campo en la UI para escribirlos — la validación de contenido en la respuesta y el User-Agent personalizado (útil contra bloqueos de WAF más agresivos que el bypass automático de Cloudflare) eran inalcanzables sin usar la API directamente. Ahora el formulario incluye un campo de palabra clave con selector presencia/ausencia (visible solo si se completa) y un campo de User-Agent, junto al checkbox de `ignoreTls`.
- **Columna `ignoreTls` en la importación masiva de monitores por CSV (tipo `http`):** antes no existía forma de activar el bypass de validación TLS al importar en lote — había que crear los monitores y luego editarlos uno por uno para marcar `ignoreTls`. Ahora la plantilla descargable incluye la columna `ignoreTls` (acepta `true`/`false`/`1`/`0`, vacía o ausente = `false`, mismo default que crear un monitor a mano) — con un ejemplo de sitio con certificado interno ya cargado. Deliberadamente **no** viene activada por defecto: cambiar el default global de seguridad de toda una plantilla habría sido más fácil de pasar por alto que activarla fila por fila donde realmente se necesita.

#### Fixed

- **El "respaldo completo" exportaba admins/viewers con `passwordHash` vacío, y la importación los rechazaba en bloque en silencio:** `findAllAdmins()`/`findAllViewersGlobal()` (`mongoose-user.repository.ts`) no incluían `.select("+passwordHash")` — el campo es `select: false` en el schema por seguridad (nunca vuelve en queries por defecto), así que cada admin/viewer exportado traía `passwordHash: ""`. El validador de `ImportBackupUseCase` exige `passwordHash` no vacío, así que **todas** las cuentas fallaban su validación al importar — pero el resultado solo mostraba "0 nuevos, 0 actualizados" sin ningún indicio de error, porque el toast de `backups-panel.ts` no mostraba la cantidad de errores por sección. Corregido en ambos lados: el repositorio ahora selecciona explícitamente el hash (igual que ya hacían `findByEmail`/`findByIdentifier`), y el resultado de importar muestra cuántos registros de cada sección (admins/viewers/canales) fallaron, con el detalle de cada error.
- **Editar y guardar un canal de notificación reseteaba silenciosamente su estado `isActive` a `true`:** `onSaveChannel()` en `alerts-panel.ts` hardcodeaba `isActive: true` en cada guardado (creación **y** edición), así que un canal pausado por otra vía volvía a quedar activo apenas se le tocaba cualquier otro campo. Corregido junto con el punto anterior.
- **`AZKIN_FIRST_ADMIN_NAME` no hacía nada:** el seeder del primer administrador (`seed-first-admin.ts`) leía la variable desde el `.env` pero nunca la pasaba al crear el usuario, así que el admin inicial quedaba sin `username` — intentar iniciar sesión con el nombre configurado (en vez del email) siempre fallaba con "Credenciales incorrectas", silenciosamente. Ahora `AZKIN_FIRST_ADMIN_NAME` se persiste como `username` del admin creado, utilizable en el campo "Correo o Usuario" del login igual que ya funcionaba para los Viewers.
- **Mensaje de error opaco `"fetch failed"` en el checker HTTP:** `fetch()` envuelve cualquier fallo (TLS, DNS, conexión rechazada) en un `TypeError` genérico con ese mismo mensaje, sin importar la causa real — un certificado autofirmado rechazado se veía exactamente igual que un timeout o un host inexistente, obligando a revisar logs del servidor para diagnosticar. Ahora el mensaje de estado del monitor muestra la causa real cuando existe (ej. `"self-signed certificate"`, `"certificate has expired"`).
- **`ignoreTls` nunca tuvo efecto real, desde que existe la función (v1.0):** el checker HTTP cargaba `undici` con `require("undici")` dentro de un `try/catch` que descartaba el error en silencio — pero `undici` nunca estuvo declarado como dependencia del backend (`package.json`), así que el `require` fallaba siempre con `MODULE_NOT_FOUND` y el despachador que ignora la validación TLS jamás se creaba. Un monitor HTTPS con "Ignorar validación de certificado SSL/TLS" marcado seguía fallando con errores de certificado exactamente igual que sin marcarlo, sin ningún indicio de que la opción no estaba aplicándose. Se agregó `undici` como dependencia explícita y el checker ahora usa su propio `fetch`/`Agent` de forma estática (no en runtime), verificado con una prueba de humo contra un servidor HTTPS real con certificado autofirmado.
- **Reimportar el propio JSON exportado de "solo monitores" fallaba para todo activo que nunca configuró `keyword`/`dnsResolver`/grupo:** Mongoose guarda esos campos con `default: null` en vez de dejarlos simplemente ausentes, y `ExportMonitorAssetsUseCase` los exporta tal cual — así que un archivo sin ninguna edición manual, generado por el propio Azkin, traía `null` literal en esos campos. El schema de validación de `ImportMonitorAssetsUseCase` los modelaba como opcionales (tolera ausencia/`undefined`) pero no nulables, así que Zod rechazaba cada fila con `"Expected string, received null"` (dos veces por monitor HTTP típico) y la importación creaba/actualizaba 0 monitores. Ahora se normaliza cualquier `null` a `undefined` antes de validar, para cualquier campo con ese mismo patrón de default en el esquema de Mongoose.
- **Importación CSV fallaba en bloque (todas las filas) si el archivo usaba `;` como delimitador y algún comentario del usuario contenía un `;` literal:** típico al reabrir y regrabar la plantilla descargada con Excel/Sheets en una configuración regional donde la coma es el separador decimal (Excel exporta CSV con `;` en ese caso). La línea de comentario sobre las tags contiene un `;` de ejemplo, así que Excel la cita entre comillas para protegerlo — y al quedar citada, deja de "empezar con `#`" a nivel de texto crudo. La detección de comentarios de Azkin (opción `comments` de Papaparse) solo mira ese caracter crudo antes de interpretar comillas, así que dejaba de reconocerla como comentario, la trataba como el encabezado real, y **todas** las filas de datos siguientes heredaban columnas equivocadas (de ahí que cada fila fallara con el mismo error "Required; Required; Expected number, received nan"). Ahora la detección de comentarios se hace sobre la primera celda ya parseada (con comillas resueltas), inmune a esto sin importar qué delimitador termine usando el archivo.

#### Changed

- **Descomposición de `settings.ts` y `dashboard.ts` (AZ-016):** ambos componentes "Dios" del frontend se dividieron en subcomponentes por dominio. `settings.ts` pasó de 1897 a 171 líneas (6 pestañas extraídas a componentes propios: TLS, Auditoría, API Keys, Respaldos, Viewers, Alertas) y ganó dos servicios/componentes compartidos nuevos (`ConfirmService`/`ConfirmModalComponent`, `ToastService`/`ToastComponent`). `dashboard.ts` pasó de 2291 a 1580 líneas (KPIs/incidentes, navbar y formulario de alta/edición de monitor extraídos a componentes propios); la parte más entrelazada (gráficos ECharts, panel de detalle, árbol de monitores del sidebar) queda documentada como remanente pendiente en `ISSUES.md` (AZ-016).

### 2026-07-21

#### Added

- **Módulo de Mantenimiento y silenciado de alertas (AZ-040):** nueva pestaña "Mantenimiento" en `/settings` para crear ventanas de mantenimiento con alcance granular (todo el pool, un grupo, o uno o más monitores puntuales) y dos modos: programada (inicio/fin) o inmediata (hasta cierre manual). Mientras una ventana está vigente, el monitor sigue guardando su heartbeat real en el historial pero **no dispara ninguna notificación**, y se muestra en el dashboard con un badge "En mantenimiento" (color sky/azul) distinto de UP/DOWN/PENDING — le da uso real al valor `MonitorStatus.MAINTENANCE`, que existía en el dominio desde antes sin ningún productor. Los heartbeats en mantenimiento quedan excluidos del cálculo de `uptime24h` (ni suman ni restan). Nuevos endpoints bajo `requireRole("admin")`: `GET/POST/PUT /api/v1/maintenance`, `POST /api/v1/maintenance/:id/end`, `DELETE /api/v1/maintenance/:id`.
- **Estado DEGRADADO y monitoreo adaptativo (AZ-042):** nuevo estado intermedio para un monitor HTTP que "se pega" en vez de caer del todo — responde, pero muy lento, o el host sigue vivo a nivel de red aunque la app dejó de responder. Se activa por dos caminos: (1) latencia por sobre `AZKIN_DEGRADED_LATENCY_MS` (default 5000ms) pasa a DEGRADADO de inmediato, sin esperar timeout; (2) tras confirmar un DOWN, si el host responde ping/TCP, se corrige a DEGRADADO con un segundo aviso. Mientras un monitor está DOWN o DEGRADADO, su intervalo de chequeo se acelera a `AZKIN_ACCELERATED_INTERVAL_SECONDS` (default 15s, nunca más rápido que el `retryInterval` propio del monitor), volviendo al intervalo normal apenas se recupera. Badge naranja en el dashboard; crédito parcial (0.5) en el cálculo de `uptime24h`. Ambos umbrales son configurables desde `/settings` → **TLS/Sistema** → "Motor de Monitoreo" (con botón "Restablecer" por campo), además de por variable de entorno.
- **Botón "Generar clave" para `AZKIN_TLS_ENCRYPTION_KEY`:** en `/settings` → **TLS/Sistema**, genera un valor de 64 caracteres hex válido enteramente en el navegador (`crypto.getRandomValues`, sin llamar al backend ni persistir nada) y lo muestra en un modal con botón de copiar — para no tener que ejecutar `node -e "..."` a mano ni arriesgarse a copiar mal el valor.
- **Auditoría ampliada a ~39 tipos de acción (antes 12) (AZ-043):** ahora también quedan registrados los intentos de inicio de sesión (éxito, contraseña incorrecta, cuenta bloqueada, identificador inexistente), crear/editar/borrar monitores individuales, notificaciones, viewers/admins (permisos, bloqueo, reset de contraseña), API Keys (crear/revocar) y ventanas de mantenimiento, además de la creación normal y la restauración/descarga de respaldos. Las ediciones (monitor, notificación, permisos de viewer, email de admin, ventana de mantenimiento) registran **qué campos cambiaron** (antes/después) en vez de solo "se editó"; en notificaciones, los valores sensibles del `config` (`webhookUrl`/`botToken`/`smtpPassword`) siempre quedan enmascarados en ese detalle, nunca en texto plano.

#### Fixed

- **Una `AZKIN_TLS_ENCRYPTION_KEY` mal formada tumbaba todo el backend al arrancar (AZ-041):** esa variable se validaba dentro del mismo `schema.safeParse(process.env)` global que el resto de configuración — un valor con un espacio, salto de línea, o que no fueran justo 64 caracteres hex hacía fallar la validación completa y el proceso llamaba `process.exit(1)`, tumbando login, monitoreo y todo lo demás por un typo en una función secundaria (TLS-desde-UI). Ahora esa validación puntual vive en una función separada (`resolveTlsEncryptionKey()`): un valor mal formado solo deshabilita la función de TLS nativo con una advertencia clara en el log de arranque, sin afectar el resto del backend. El resto de variables igual de críticas (`AZKIN_JWT_SECRET`, `AZKIN_MONGO_URI`, `AZKIN_CORS_ORIGIN`) siguen fallando rápido ante un valor inválido, sin cambios.
- **El botón "Exportar 48h (CSV)" de la tabla de Revisiones recientes devolvía solo 24h de datos:** el endpoint `GET /api/v1/stats/monitor/:id/events`/`.../groups/:groupName/events` capaba `durationMs` a un máximo de 24h aunque el selector de rango del frontend ya ofrecía la opción "48h" desde antes — la ventana pedida se recortaba en silencio, sin ningún aviso de que el CSV exportado cubría menos horas de las seleccionadas. El límite del backend ahora es 48h, igualando el máximo que el frontend ya ofrecía.
- **Texto ilegible en modo claro en varios puntos (`/settings` y el dashboard):** el tema claro/oscuro de Azkin no usa el mecanismo estándar de Tailwind (`dark:`), sino una hoja de overrides escrita a mano (`frontend/src/styles.css`) que solo blanquea un listado fijo de clases exactas — cualquier clase usada en el código que no estuviera en esa lista se quedaba con sus colores de modo oscuro tal cual, produciendo texto oscuro sobre cajas oscuras al caer sobre un fondo blanco. Afectaba, entre otros: la tarjeta de un canal de notificación existente, el checkbox de sesión TV extendida, la advertencia de `AZKIN_TLS_ENCRYPTION_KEY`, el estado del SMTP de aplicación, las tarjetas del historial de auditoría (incluido el nuevo detalle de "qué se modificó"), el identificador del admin conservado en "Zona de peligro", y los selectores de rango 6h/12h/24h/48h de la tabla de Revisiones recientes. Corregido generalizando los selectores de `styles.css` (de listas de clases exactas a selectores de atributo que cubren cualquier variante de opacidad) y oscureciendo los tonos claros de rosa/naranja pensados solo para fondo oscuro. Verificado visualmente en las 4 pestañas de Settings, el dashboard general y el detalle de un monitor.

#### Changed

- **Reordenamiento visual de `/settings` para pantallas anchas (AZ-044):** tras varias iteraciones sumando pestañas y secciones nuevas (TLS, SMTP de Aplicación, Motor de Monitoreo, Mantenimiento, Auditoría ampliada), la mayoría del contenido quedaba apilado en una sola columna angosta centrada, desaprovechando el ancho disponible en un uso de escritorio (Azkin está pensado para computador, no para móvil). Las pestañas **TLS/Sistema** y **Respaldos** ahora usan un grid de 2 columnas en pantallas anchas; **API** y **Auditoría** quedan ensanchadas (siguen en una sola columna, correcto para su contenido). Sin cambios de comportamiento, puramente reestructuración de layout — verificado visualmente sin errores de consola en las 4 pestañas.
- **README: sección "Requisitos del Sistema" con datos medidos, no genéricos** (tamaño real de las 3 imágenes Docker, consumo de RAM de MongoDB/WiredTiger, tamaño de la colección de heartbeats con TTL) y eliminación de una advertencia de `pnpm install` causada por un campo `pnpm.onlyBuiltDependencies` redundante en `backend/package.json` (ya cubierto por `pnpm-workspace.yaml`).
- **Nueva sección "Requisitos de red" en `docs/instalacion-docker.md` (§12):** tabla de puertos de entrada (cuáles son obligatorios para usuarios normales, cuáles opcionales según qué funciones uses, y cuál nunca debe exponerse a la red) y de salida (protocolo/puerto exacto por tipo de monitor y por canal de notificación) — pensada para saber exactamente qué pedirle al área de Redes al desplegar Azkin en un entorno con firewall perimetral.

### 2026-07-22

#### Added

- **Módulo de Informes Periódicos de Disponibilidad y Reportes en PDF (AZ-045):** nueva pestaña "Informes" en `/settings` para crear definiciones de informe (Diario/Semanal) con alcance granular (todo el pool, un grupo, o monitores puntuales — mismo selector que Mantenimiento/permisos de Viewer), horario configurable y destinatarios (correo de alertas global ya configurado en "SMTP de Aplicación", o una lista de correos propia). Cada informe consolida incidentes, downtime acumulado y % de uptime del periodo (con comparación de tendencia vs. el periodo anterior equivalente), un Top de indisponibilidad/degradación y un listado separado de servicios sin incidentes, y lo envía por correo con un PDF ejecutivo adjunto (KPIs, tablas, histograma de caídas) generado en memoria con `pdfmake` — sin Puppeteer/Chromium ni el paquete nativo `canvas` (los gráficos usan las primitivas de dibujo vectorial propias de pdfmake). Un cron interno (`node-cron`, sin dependencias nativas) revisa cada 15 minutos qué informes habilitados coinciden con su horario y los envía automáticamente; botones "Enviar ahora" y "Descargar PDF" permiten probar cualquier informe bajo demanda, sin esperar al cron. Exclusivo de Admin, sin ningún punto de entrada para Viewer ni desde el Dashboard general.

#### Fixed

- **El nuevo módulo de Informes (AZ-045) contaba huecos de monitoreo detenido como downtime real, y "Enviar ahora" podía crear informes duplicados (AZ-047):** el cálculo de uptime le atribuía a un heartbeat toda la duración hasta el siguiente registro, sin límite — un reinicio del backend que dejara horas sin heartbeats hacía que el último estado conocido (a veces un DOWN) se "estirara" sobre esas horas de silencio del motor de monitoreo, no del sitio en sí, produciendo cifras de uptime absurdamente bajas (~17%) para monitores con solo un par de caídas reales. Ahora la duración atribuida a un heartbeat se acota a un tope derivado del intervalo de chequeo configurado del monitor (con margen de seguridad); el exceso se excluye del cálculo en vez de contarse como downtime (o como uptime, si el hueco terminaba en un estado UP). Por separado, el botón "Enviar ahora" del formulario de un informe nuevo reseteaba el formulario antes de que el envío terminara, sin deshabilitar ningún botón — un clic de más en esa ventana creaba un informe duplicado en vez de actualizar el recién creado; ahora ambos botones quedan deshabilitados mientras hay un guardado/envío en curso, y "Enviar ahora" deja el formulario en modo edición sobre el informe que acaba de crear.
- **El rango de fechas del PDF/correo de Informes se mostraba en UTC, no en la hora local del servidor (AZ-048):** el encabezado imprimía algo como "15:51 (UTC)" mientras el reloj local marcaba una hora bastante distinta — la programación del informe (`hour`/`dayOfWeek`) ya se decide en hora local del servidor, así que mostrar el rango en UTC desalineaba lo impreso con la hora que el admin configuró y con el reloj de quien lo lee. Ahora el rango se imprime en hora local del servidor, sin la etiqueta UTC.

### 2026-07-23 – 2026-07-24

#### Added

- **Federación Zero-Friction y Gráficos Comparativos ECharts Multi-Nodo (AZ-049 / AZ-050):**
  - **Enrolamiento Bilateral en 1 Paso:** enrolar el Nodo 2 pegando el código generado en el Nodo 1 deja a ambos nodos en estado `enrolled` y activos inmediatamente, sin pasos manuales ni configuraciones duplicadas.
  - **Notificaciones en Tiempo Real y Cero F5:** integración del evento `federation:enrolled` vía Socket.IO en `RealtimeService` para notificar mediante Toast (`¡Instancia federada "[Nodo]" lista y conectada!`) y recargar las señales de Angular al instante sin refrescar la página.
  - **Descubrimiento y Enlace Automático:** enlazado automático de monitores coincidentes entre nodos por nombre o dirección/target, preservando la independencia de la barra lateral de cada servidor (sin generar monitores stubs pendientes de verificación).
  - **Gráfico Comparativo Multi-Nodo ECharts:** el gráfico principal de latencia incluye un botón de conmutación **`🌐 Multi-Nodo: ON / OFF`** que grafica simultáneamente en el mismo eje temporal las curvas de latencia del nodo local (*Este servidor*) y de todos los nodos federados remotos, incluyendo leyenda interactiva y tooltip con comparación lado a lado.
- **Federación de instancias en distintas regiones geográficas (AZ-049):** nueva pestaña "Multi-Región" en `/settings` para comparar el estado de un mismo servicio visto desde otra instancia Azkin independiente (ej. un VPS en Chile y otro en Asia), sin depender de un servidor central. Dos instancias se enrolan con un token de un solo uso (mismo concepto que el enrollment token de Elasticsearch/Kibana): cada una genera su propio certificado autofirmado (`node-forge`, sin CA compartida) y la confianza queda fijada por la huella (fingerprint) de ese certificado. A partir de ahí, un listener mTLS dedicado (`AZKIN_FEDERATION_PORT`, default `8444`, separado del puerto de la API) valida esa huella en **cada request** — revocar una federación corta el acceso de inmediato, incluso sobre una conexión ya abierta (verificado manualmente). El Admin vincula un monitor local con su equivalente remoto explorando el catálogo de monitores del par (`GET /federation/monitors`); un cron interno sondea cada 2 minutos los vínculos activos (`GET /federation/sync`, colección `FederatedHeartbeat` Time-Series con el mismo TTL de 30 días que los heartbeats locales) y avisa por correo si una federación deja de reportar por más de 3 ciclos. El detalle de un monitor vinculado muestra un selector "Por región / Combinado" — el combinado siempre queda etiquetado como valor derivado (misma regla de severidad `DOWN > DEGRADED > PENDING > MAINTENANCE > UP` que ya usan los Monitor Groups, extraída a un helper compartido), nunca reemplaza la vista por región. Límite duro de 5 instancias federadas simultáneas, por decisión deliberada de alcance (no una limitación técnica).
- **Gestión de puerto mTLS y pruebas de conectividad TCP de federación:** control desde `/settings` → **Multi-Región** para configurar el puerto mTLS (`AZKIN_FEDERATION_PORT`) y ejecutar pruebas de conectividad TCP hacia instancias remotas antes de enrolar o sincronizar.
- **Definición de URL pública (`ownUrl`) para nodos federados:** permite definir y validar la URL o IP accesible de la propia instancia frente a pares remotos, soportando esquemas `mtls://` o `https://` y normalizando puertos.
- **Reactivación y eliminación permanente de instancias federadas:** endpoints y botones en UI para reactivar un par federado previamente revocado (`POST /api/v1/federation/instances/:id/reactivate`) o borrarlo definitivamente (`DELETE /api/v1/federation/instances/:id/purge`), limpiando automáticamente sus vínculos de monitores.
- **Derivación automática de `AZKIN_TLS_ENCRYPTION_KEY`:** si la variable no está explícitamente definida en `.env`, se deriva dinámicamente a partir de `AZKIN_JWT_SECRET` para asegurar la encriptación TLS sin requerir configuración manual.

### 2026-07-27

> Día de la segunda auditoría de seguridad completa y su lote asociado de hardening/limpieza.

#### Fixed

- **En `/settings` → Sistema (antes "TLS/Sistema"), subir un archivo para "Certificado (PEM)" no mostraba nada, y subir la "Clave privada" hacía aparecer el certificado (no la clave):** `onTlsFileSelected()` mutaba el campo del formulario dentro del callback `FileReader.onload` — un callback async nativo del navegador, no un binding de plantilla de Angular. Esta app corre sin `zone.js` (no está en `package.json`, Angular 21 con Signals), así que esa mutación no disparaba detección de cambios por sí sola: el textarea quedaba "un click atrasado", y el contenido de un archivo recién subido solo se veía reflejado después de interactuar con OTRO campo — dando la falsa impresión de que el archivo se había subido al campo equivocado. Reproducido y verificado con un script de Playwright contra la app real (subida de 3 archivos con contenido distinguible a cada campo) antes de que esta función de HTTPS nativo se eliminara del todo (ver *Removed* más abajo).
- **Cambiar la contraseña de un Viewer/Admin/la propia mostraba siempre un error genérico sin explicar el motivo real, dando la sensación de que el botón "no funcionaba":** `resetAdminPassword`/`changeOwnPassword`/`changeViewerPassword` (`user.controller.ts`) respondían sus validaciones (contraseña débil, contraseña actual incorrecta, cuenta no encontrada) escribiendo `res.json({ error: "mensaje" })` a mano, un envelope distinto al que usa el resto de la API (`{ error: { code, message } }`, producido por `errorHandler`). El frontend (`extractApiErrorMessage`) solo sabe leer ese segundo formato, así que cualquier rechazo de estos 3 endpoints mostraba el toast genérico ("Error al cambiar contraseña.") en vez del motivo real — más notorio desde que la política de contraseña (ver *Security* más abajo) exige letra + número, no solo longitud. Corregido: los 3 métodos (y `updatePreferences`) ahora lanzan la excepción de dominio correspondiente (`ValidationError`/`NotFoundError`/`UnauthorizedError`), que `errorHandler` traduce al envelope real — el toast ya muestra el motivo específico ("La contraseña debe tener al menos 8 caracteres, incluyendo al menos una letra y un número", "La contraseña actual no es correcta", etc.).

#### Changed

- **Limpieza de código: sin referencias a números de ticket internos (AZ-034):** los comentarios y descripciones de tests en `backend/src`, `frontend/src` y los archivos de configuración (`.env.example`, `compose.yaml`, `compose.dev.yaml`) ya no mencionan códigos como `AZ-006` o `AZ-029` — quedan solo las explicaciones funcionales, sin depender de cruzar con `ISSUES.md` para entender un comentario. Sin cambios de comportamiento; verificado con typecheck, build y la suite de tests completa.
- **Aislamiento de red Docker y limpieza de variables de entorno:** `azkin-db`, `azkin-back` y
  `azkin-front` ahora comparten una red bridge dedicada (`azkin-network`) en vez de la red
  `default` de Compose. El backend siempre se conecta a Mongo internamente vía `azkin-db:27017`,
  nunca por un puerto de host. `azkin-db` publica un puerto adicional en el host (`27017` por
  defecto, `AZKIN_MONGO_PORT` para cambiarlo) solo para depuración directa (Compass, mongosh),
  enlazado exclusivamente a `127.0.0.1` — no alcanzable desde la red, y con número configurable
  para no chocar con otro Mongo local en el mismo servidor. `AZKIN_MONGO_URI` ya no se define en
  `.env`: el
  compose la construye automáticamente a partir de `AZKIN_MONGO_USER`/`AZKIN_MONGO_PASSWORD`,
  eliminando una fuente de desincronización si se cambiaban las credenciales sin actualizar la URI
  a mano. Se eliminó `AZKIN_VERSION` (no se leía en tiempo de ejecución — `/health` toma la
  versión de `backend/package.json`). `AZKIN_PORT` se renombró a `AZKIN_BACK_PORT` para el mapeo
  de puerto del host, dejando `AZKIN_PORT` como una constante interna del contenedor (siempre
  `3000`, ya no configurable desde `.env`). **Acción requerida al actualizar:** si tu `.env`
  existente define `AZKIN_PORT`, `AZKIN_MONGO_URI` o `AZKIN_VERSION`, esas líneas ya no se leen —
  reemplázalas siguiendo [`docs/instalacion-docker.md`](docs/instalacion-docker.md).
- **Orden y nombre de las pestañas de `/settings`:** reordenadas a Canales de Alerta, Viewers/Usuarios, Informes, Multi-Región, Sistema, API, Mantenimiento, Respaldos, Auditoría; la pestaña de federación (AZ-049) pasa a llamarse "Multi-Región" en la UI (el identificador interno de la pestaña no cambió). La pestaña antes llamada "TLS/Sistema" pasa a llamarse solo "Sistema" (ver *Removed*).

#### Removed

- **Listener HTTPS nativo del backend (AZ-006), configurable desde `/settings` → TLS/Sistema.** Se eliminó por completo del código (`HttpsServerManager`, `ApplyTlsConfigUseCase`/`GetTlsConfigUseCase`, `ITlsConfig`/`MongooseTlsConfigRepository`, `PUT`/`GET /api/v1/system/tls`, y la sección de subida de certificado en la UI) por dos motivos: (1) publicar ese puerto directo al host reabría, de forma inherente al diseño de la función, el mismo riesgo que AZ-055 ya cerró para el puerto plano — evadir el rate limiter falsificando `X-Forwarded-For`, ya que ese listener sirve la misma app Express completa sin pasar por nginx; (2) en Docker Desktop (Windows/Mac, no Linux nativo) no existe forma de evitar publicar ese puerto explícitamente para que sea alcanzable, a diferencia de lo que ese modelo asumía. La forma soportada de servir HTTPS pasa a ser terminarlo en nginx (`frontend/nginx.conf`), delante del backend — instrucciones completas en `docs/instalacion-docker.md` §6. `AZKIN_HTTPS_PORT` se eliminó de `.env`/`compose.yaml`/`compose.dev.yaml` (ya no hay nada que escuche en ese puerto). `AZKIN_TLS_ENCRYPTION_KEY` y su cifrado AES-256-GCM (`tls-key-cipher.ts`) **no** se tocaron: siguen protegiendo el secreto compartido de la federación de instancias (AZ-049), su único consumidor desde ahora. La pestaña de `/settings` pasa a llamarse solo "Sistema" (conserva SMTP de Aplicación y Motor de Monitoreo, sin cambios). **Acción requerida si usabas esta función:** el certificado ya cargado deja de servir — configurá HTTPS en nginx siguiendo la guía nueva de `docs/instalacion-docker.md` §6 si lo necesitás.

#### Security

- **Segunda auditoría de seguridad completa, 15 hallazgos corregidos (AZ-052 a AZ-066):**
  - **Bypass de TLS en alertas por email (AZ-052):** `MultichannelNotifier.sendEmail()` ya no desactiva la validación de certificado de forma incondicional — usa el default seguro de `nodemailer`, igual que el correo transaccional.
  - **Toma de cuentas ajenas (AZ-053):** restaurar un backup ya no sobrescribe el `passwordHash` de una cuenta ya existente (solo aplica a cuentas nuevas), y ahora exige que tenga forma de hash bcrypt real; `PUT /users/admins/:id/password` verifica que el id objetivo sea realmente un Admin antes de resetear su contraseña (antes aceptaba el id de un Viewer de cualquier Admin).
  - **Revocación de sesión y tipos de token (AZ-054):** bloquear o eliminar una cuenta corta su acceso en la siguiente request (antes solo se revisaba en login/refresh, nunca en requests normales). Los JWT llevan ahora un claim `typ` (`access`/`refresh`) que impide usar uno en lugar del otro. **Acción requerida al actualizar:** todas las sesiones activas se cierran al desplegar esta versión (los tokens emitidos antes no tienen el claim nuevo) — hay que volver a iniciar sesión una vez.
  - **Rate limiter anti fuerza-bruta evadible (AZ-055):** en producción (`compose.yaml`), el servicio `backend` ya no publica ningún puerto por defecto — `azkin-db`/`azkin-back`/`azkin-front` se hablan entre sí por nombre de servicio dentro de `azkin-network` (nginx ya proxya `/api/`/`/socket.io/`), lo cual nunca necesitó un puerto publicado al host. El bloque `ports:` queda comentado y listo para descomentar (enlazado a `127.0.0.1`, no a todas las interfaces) para quien de verdad necesite llegar al backend sin pasar por nginx. En desarrollo (`compose.dev.yaml`) el puerto sigue publicado por defecto (enlazado a `127.0.0.1`), porque el dev-server de Angular lo necesita. **Acción requerida si accedías al backend directo en producción:** usa el frontend, o descomentá el bloque `ports:` en tu copia local de `compose.yaml` asumiendo el riesgo — ver `docs/instalacion-docker.md` §9/§12.
  - **Token de reset en logs (AZ-056):** el modo mock de envío de correo (sin SMTP configurado) ya no imprime el token/link de recuperación de contraseña en texto plano en los logs; nuevo aviso de arranque si `AZKIN_SMTP_*` está incompleto.
  - **Cambio de contraseña propia sin verificar la actual (AZ-057):** `/profile` ahora exige la contraseña actual para poder cambiarla.
  - **Inyección HTML/JSON en informes y webhooks (AZ-058):** el email de informes periódicos escapa entidades HTML en nombres de informe/monitor; el body de un canal webhook escapa comillas/backslashes al sustituir variables, para que un nombre de monitor no pueda romper o adulterar el JSON enviado.
  - **Inyección de fórmulas en CSV (AZ-059):** exportar la tabla de revisiones a CSV neutraliza celdas que empiezan con `= + - @`, evitando que se ejecuten como fórmula al abrir el archivo en Excel/Sheets.
  - **Credenciales SNMP sin enmascarar (AZ-062):** un Viewer con permiso sobre un monitor SNMP ya no ve `snmpCommunity`/`snmpV3AuthKey`/`snmpV3PrivKey` en texto plano (los Admin sí, para poder editarlos); el historial de auditoría tampoco los expone en el diff de cambios.
  - **`AZKIN_JWT_SECRET` sin longitud mínima (AZ-063):** ahora exige al menos 32 caracteres al arrancar — de él se deriva también la clave de cifrado en reposo de la federación de instancias.
  - **Credenciales de ejemplo sin verificar (AZ-064):** el backend advierte fuerte al arrancar si `AZKIN_MONGO_PASSWORD`/`AZKIN_FIRST_ADMIN_PASSWORD`/`AZKIN_PROMETHEUS_PASS` siguen siendo exactamente el valor de ejemplo de `.env.example`.
  - **Sin cabeceras de seguridad, contenedor como root (AZ-065):** el backend monta `helmet()` (CSP restrictiva, ya que solo sirve JSON) y nginx agrega `X-Frame-Options`/`X-Content-Type-Options`/`Referrer-Policy`/CSP `frame-ancestors 'none'`. El contenedor `azkin-back` corre ahora como usuario sin privilegios (`node`, no root) — verificado con `docker build`/`docker run` reales, incluyendo que el checker de Ping sigue funcionando vía `cap_add: NET_RAW` en compose.
  - **Miscelánea de hardening (AZ-066):** rate limiters independientes por endpoint de auth (antes uno compartido entre 4, y `/refresh` sin ninguno), política de contraseña mínima (letra + número, no solo longitud) reusada en todo el sistema, advertencia si `AZKIN_BCRYPT_COST` baja de 10, algoritmo JWT (`HS256`) fijado explícitamente, aviso si la URL propia de federación usa HTTP sin cifrar fuera de un entorno de desarrollo, escape de Markdown en alertas de Telegram, y eliminación del fallback de autenticación de Socket.IO por query string (nunca usado por el frontend, evita que un JWT quede expuesto en logs de acceso).
  - Quedan deliberadamente diferidos (documentados con su razón en `ISSUES.md`): reautenticación/enmascarado de secretos en el backup completo (AZ-060, rompería su propósito de disaster-recovery), scoping de API Keys a monitores específicos (AZ-061, feature nueva de tamaño comparable a una issue propia), y bloqueo de cuenta por intentos fallidos (AZ-066 ítem 2, requiere diseño propio).

### 2026-07-29

#### Fixed

- **El estado DEGRADADO se disparaba con un simple ping ICMP al host, no con el puerto real de la app (AZ-046):** tras un DOWN confirmado de un monitor HTTP, la heurística de degradación (AZ-042) lo reclasificaba a DEGRADADO si **ping o el puerto TCP** de la app respondían — pero un ping ICMP solo confirma que el host está vivo, no que el servicio monitoreado lo esté; un host con más de un servicio respondía ping con normalidad aunque el puerto exacto del monitor estuviera completamente cerrado (`ECONNREFUSED`), generando una alerta "DEGRADADO" contradictoria justo después de una caída real y confirmada. Ahora la reclasificación depende únicamente de un handshake TCP exitoso contra el puerto exacto de la app; si el puerto rechaza la conexión, el DOWN queda como veredicto final sin importar si el host responde ping.

### 2026-08-03 (día de esta publicación)

> El trabajo real hecho hoy: los dos puntos de abajo. Todo lo anterior en esta versión ya
> estaba en el repo antes de hoy — ver la nota al inicio de `[1.2.1]`.

#### Fixed

- **Consolidación y visualización de grupos con monitores pausados:** Se corrigió el cálculo de uptime y estado consolidado de los Monitor Groups para ignorar elementos inactivos (`isActive === false`) en el backend (`GetGroupOverviewUseCase`) y en el frontend (computed de `groupedMonitors`, `selectGroup`, y actualización por websockets `onHeartbeat`). Esto evita falsos estados de "INCIDENCIAS" y porcentajes de uptime reducidos. Además, el grid central de componentes del grupo representa ahora correctamente a los monitores inactivos con el badge gris `PAUSED` y la latencia `--` en lugar de mostrarlos como `DOWN`.

#### Changed

- **Modo Nyan Cat disponible para todos los roles:** Se eliminó la restricción de rol en el botón secreto de Nyan Cat (`🐱`) del navbar. Ahora está visible y funcional para todos los usuarios (incluyendo Viewers) y se persiste correctamente en sus preferencias de usuario a través de la API (`PUT /preferences`).

## [1.2.0] - 2026-07-19

Release grande: cierra una auditoría de seguridad crítica, un lote de 8 mejoras de UX/funcionalidad
y una auditoría completa de calidad de código/deuda técnica (backend y frontend). Ver `ISSUES.md`
para el detalle punto por punto de cada item (`AZ-008` a `AZ-032`).

### Added
- **API pública con API Keys:** nuevo prefijo `/api/public/v1/monitors` autenticado por header `X-API-Key` (scopes `read`/`write`), pensado para integrar sistemas externos (Grafana, scripts, CI/CD) sin usar una sesión de usuario. Gestión de keys desde `/settings` → pestaña **API** (generar, listar por `keyPrefix`, revocar). Solo se persiste el hash SHA-256 de cada key; el valor en claro se muestra una única vez al crearla. Documentación completa con ejemplos `curl` en [`docs/api-publica.md`](docs/api-publica.md).
- **Gestión de otras cuentas Administrador:** editar email, resetear contraseña, bloquear/desbloquear y eliminar otras cuentas Admin desde `/settings` (con protección de auto-bloqueo/auto-eliminación). Un admin bloqueado no puede iniciar sesión ni renovar su token.
- **Importación masiva de monitores vía CSV:** arrastrar y soltar un `.csv` (o plantilla descargable) en la pestaña Respaldos; a diferencia de la restauración de un backup JSON, una fila inválida no descarta el resto del lote — se reportan los errores por fila y se importan las válidas.
- **Historial de auditoría consultable:** nueva pestaña "Auditoría" en `/settings` y endpoint `GET /api/v1/audit-log` — antes los eventos sensibles (borrado masivo, cambios de TLS, recuperación de contraseña) se registraban en Mongo pero no había forma de consultarlos sin conectarse a la base de datos.
- **Estado y prueba del SMTP de aplicación:** nueva sección en `/settings` que muestra si el SMTP usado para recuperación de contraseña está configurado (sin exponer la contraseña) y permite enviar un correo de prueba real antes de que un usuario lo necesite.
- **Modo TV / Kiosko 4K:** las sesiones con `isTvSessionEnabled` ahora reciben un token de sesión de 1 año (antes el flag no tenía ningún efecto) y activan un modo visual con fuentes/espaciados ampliados para lectura a distancia, ocultando controles no esenciales.
- **Certificados TLS por archivo:** además de pegar el PEM como texto, cada campo (certificado, clave privada, cadena intermedia) admite subir un archivo.
- **Plantillas de notificación mejoradas:** cheatsheet de variables clickeable (inserta `{{variable}}` en la posición del cursor) y selector de emojis, dentro del editor de plantillas por evento.
- **Sesión renovable vía cookie segura:** `POST /auth/refresh` y `POST /auth/logout` quedaron completamente implementados — el login ahora emite, además del access token, un refresh token de 7 días (1 año en sesiones TV) persistido como cookie `HttpOnly`/`SameSite=Lax`, rotado en cada renovación.

### Changed
- **El token de acceso ya no se persiste en `localStorage`:** vive solo en memoria; la sesión se rehidrata tras recargar la página llamando a `/auth/refresh` (que lee la cookie `HttpOnly`, inaccesible a JavaScript). Mitiga el robo de sesión vía XSS.
- **Formulario de canal de alerta sin saltos visuales:** layout de 2 columnas basado en el ancho real de la tarjeta (`@container`, no en el viewport) — los campos específicos de cada canal (Slack/Telegram/Email/Webhook) ya no reordenan el resto del formulario al cambiar de tipo, y ya no se comprimen de forma ilegible cuando la tarjeta ocupa una fracción angosta de una pantalla ancha.
- **Métricas Prometheus (`/metrics`) endurecidas:** sin credenciales por defecto en el código (antes usaba `prom_scraper`/una contraseña de ejemplo si no había nada configurado); comparación de credenciales en tiempo constante; la API Key solo se acepta por header (ya no por query string, que quedaba en logs de acceso).
- **Rate limiting en autenticación:** `/register`, `/login`, `/forgot-password` y `/reset-password` limitan a 10 intentos cada 15 minutos por IP.
- **Notificaciones:** `GET/POST/PUT /notifications` enmascaran los campos sensibles del `config` (`webhookUrl`, `botToken`, `smtpPassword`), mostrando solo los últimos 4 caracteres; el formulario de edición sigue funcionando de forma transparente (el backend reconoce el valor enmascarado y conserva el secreto real si no se modificó).
- **`AZKIN_CORS_ORIGIN` ya no tiene un valor por defecto permisivo:** debe configurarse explícitamente (puede seguir siendo `"*"` en desarrollo, pero como decisión consciente, con warning de arranque).
- **Costo de bcrypt configurable** vía `AZKIN_BCRYPT_COST` (antes fijo en 10).
- Refactor amplio de calidad de código: unificación de la política de acceso a monitores en un único helper, eliminación de tipado `any` en el borde HTTP/JWT/notificador multicanal (tipos discriminados por canal), eliminación de lógica de negocio y acceso directo a Mongoose desde `composition-root.ts`/`stats.controller.ts`, helpers compartidos de mapeo Mongoose→dominio y extracción de mensajes de error, función única de normalización de estado de monitor (antes duplicada y divergente en 6 puntos) y de extracción de errores HTTP (antes producía literalmente `"[object Object]"` en un toast).

### Fixed
- **Vulnerabilidad crítica:** un usuario con rol Viewer podía navegar directamente a `/settings` y, en algunos endpoints, invocar rutas de administración — el frontend solo ocultaba los controles visualmente. Ahora `/settings` exige rol Admin (frontend y backend) y existe `/profile` para que cualquier rol autenticado gestione su propia cuenta.
- **El tema claro/oscuro se reseteaba a oscuro** al refrescar la página en `/settings` o `/profile` (el tema solo se aplicaba desde el Dashboard).
- **`domainExpiry` fabricado:** el "días hasta vencimiento del dominio" mostrado en la UI se calculaba con un hash determinístico del hostname, no con una consulta WHOIS/RDAP real. Se eliminó el cálculo falso; el campo ahora es `null` (mostrado como "no disponible") hasta que exista una fuente de datos real.
- **Código de error de cuota indistinguible:** `QuotaExceededError` reutilizaba el mismo código que un error de validación genérico; ahora tiene su propio código (`QUOTA_EXCEEDED`).

### Security
- Ver la sección *Changed* — endurecimiento de `/metrics`, rate limiting, CORS explícito, costo de bcrypt configurable, enmascarado de secretos de canales de notificación y migración del token de sesión fuera de `localStorage` son, en conjunto, el cierre de la auditoría de seguridad de esta release.

## [1.1.0] - 2026-07-18

### Added
- **Recuperación de contraseña:** flujo completo (solicitud + token de un solo uso + cambio) con mensajes anti-enumeración; el registro público de administradores queda deshabilitado tras crearse el primer admin (auto-bootstrap).
- **Plantillas de notificación por canal:** email, webhook, Telegram, Slack y Discord admiten plantillas configurables por tipo de evento con variables dinámicas y vista previa.
- **Enrutamiento centralizado de alertas:** cada canal puede suscribirse a "todas las alertas" o a una selección de eventos (`DOWN`, `RECOVERED`, `LATENCY_HIGH`, `DEFACEMENT`).
- **Respaldos persistidos:** estrategia de "acumular" o "reemplazar último respaldo" al generar copias de seguridad, con listado y descarga de respaldos guardados.
- **Borrado masivo de monitores:** selección múltiple en el dashboard con confirmación y resumen de impacto.
- **TLS/HTTPS nativo:** el backend admite un listener HTTPS configurable (certificado, clave, cadena intermedia y puerto) gestionado desde la UI de administración, con auditoría de cambios.
- **Auditoría mínima:** registro de acciones administrativas sensibles (borrado masivo, reemplazo de respaldos, cambios de TLS, recuperación de contraseña).
- **Endpoint de versión:** `GET /health` expone la versión desplegada; el login muestra la misma versión.

### Fixed
- **Permisos de Viewer:** los permisos (`all`/`group`/`monitor`) ahora se incluyen en el token de sesión — antes un Viewer con permisos configurados no veía ningún monitor. Las rutas de escritura de monitores, viewers, respaldos y notificaciones ahora exigen rol Admin (antes cualquier Viewer autenticado podía crear/editar/eliminar monitores).

## [1.0.0] - 2026-07-16

### Added
- **Monitoreo SNMP v1/v2c/v3:** Implementación básica para configuración y lectura de OIDs en equipos de red.
- **Canales de Alerta (SMTP/SMTP Seguro):** Formulario avanzado en el panel de configuración para el envío de alertas de caída mediante servidor SMTP y notificaciones multicanal.
- **Bypass de Cloudflare WAF:** Capacidad de detección inteligente de proxies de Cloudflare (estados 403/503 con firmas CF), marcando la conexión como `UP (CF WAF)` en lugar de reportar caídas falsas.
- **Modo Nyan Cat (Easter Egg):** Activación visual en los gráficos de latencia. Un Nyan Cat animado de gran escala (`[85, 52]`) vuela en tiempo real siguiendo el último punto de latencia registrado.
- **Efecto de Transición de Tema (Claro/Oscuro):** Implementación de View Transitions API con efecto de círculo envolvente que se propaga desde la posición del cursor en ambas direcciones.

### Changed
- **Nombres de Contenedores Docker:** Modificados a nombres estáticos semánticos: `azkin-front`, `azkin-back` y `azkin-db`.
- **MongoDB 8.x:** Actualización del motor de base de datos de la versión 7 a la 8 en todos los entornos Docker compose.
- **pnpm 11.13.1:** Actualización global y del `packageManager` en el frontend para forzar el uso de la versión de pnpm más reciente.
- **Panel de Configuración `/settings` Premium:** Rediseño estilo SaaS premium inspirado en Vercel, con sub-menús horizontales dinámicos y pie de acciones a la derecha.
- **Visualización de Gráficos de Grupo:** Aumento de fuentes y tamaño de leyenda con bloques de color grandes y legibles, diseñado para su visualización en pantallas gigantes (TV).
- **Eliminación de Alertas Nativas:** Reemplazo de los diálogos `alert()` del navegador por modales de confirmación personalizados y notificaciones interactivas (toasts).

### Fixed
- **Validación de URL:** Autocompletado automático de protocolos `http://` / `https://` y validación de sintaxis en el guardado de monitores.
- **Renderizado Reactivo de Gráficos:** Vinculación de efectos de Angular (`effect()`) para forzar la actualización inmediata de los gráficos de ECharts al cambiar el tema o el modo Nyan Cat sin recargar la página (cero F5).
- **Caché e Instantaneidad en SSL/WHOIS:** Optimización en las verificaciones periódicas de certificados y dominios para evitar tiempos de espera prolongados.
