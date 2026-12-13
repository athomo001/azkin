# <p align="center"><img src="assets/logo-azkin.png" alt="Azkin Logo" width="220"/></p>

# <p align="center">Azkin</p>

<p align="center">
  <strong>Plataforma profesional de monitoreo  y servicios de red en tiempo real.</strong>
</p>

<p align="center">
  🇪🇸 Español | <a href="./README.en.md">🇬🇧 English</a>
</p>

<p align="center">
  <a href="https://github.com/sponsors/athomo001">
    <img src="https://img.shields.io/badge/Sponsor-GitHub%20Sponsors-ea4aaa?style=for-the-badge&logo=githubsponsors&logoColor=white" alt="Sponsor en GitHub Sponsors" />
  </a>
</p>

> 🗿 **El nombre:** **Azkin** (del mapudungún **azkintun**) significa mirar hacia lo lejos, contemplar el horizonte, atisbar o vigilar desde un mirador — justo lo que hace esta plataforma con tus servicios.

---


## 🚀 Descripción General

**Azkin** es una solución para el monitoreo de disponibilidad, integridad y rendimiento de servicios web y redes en tiempo real.

> 📚 **Explicacion Coloquial**

## Esta wea está pensada para cachar al tiro el uptime de varias páginas, servicios y redes, ver cuándo algo se cae (downtime), cuánto se demora en responder (latency) y recibir alerts en tiempo real para reaccionar rápido sin andar adivinando qué wea pasó.

La plataforma soporta múltiples tipos de verificación:

- **HTTP/HTTPS:** Latencia, códigos de respuesta, validación de palabras clave (presencia/ausencia) y detección/bypass inteligente de **Cloudflare WAF**.
- **Ping (ICMP):** Comprobación de estado a nivel de capa de red.
- **Puerto (TCP/UDP):** Monitoreo genérico de socket — IP/hostname + puerto + protocolo — para servicios internos sin interfaz web (SSH, RDP, SMB, o cualquier caso aislado).
- **DNS Resolver:** Consulta DNS activa (registros A, AAAA, CNAME, MX, TXT) contra un servidor específico — valida que un servidor DNS interno o externo realmente resuelva nombres, no solo que responda ping.
- **Push Pasivo:** Agente pasivo (heartbeat remoto hacia Azkin).
- **SNMP (v1/v2c/v3):** Lectura avanzada de OIDs para equipos de red.
- **Uptime 24h:** Cálculo de disponibilidad porcentual por monitor y por grupo para seguimiento operativo.
- **Alertas de CVE:** sobre los mismos monitores HTTP y SNMP, detecta qué software y versión corren y avisa cuando aparece un CVE crítico que los afecta (ver [Funcionalidades destacadas](#-funcionalidades-destacadas)).

Para conocer el diseño detallado de la arquitectura de Clean Architecture, el funcionamiento del bypass de Cloudflare WAF, los Modos Temáticos y el modelado de datos, consulta la [Documentación de Arquitectura de Azkin](./docs/ARCHITECTURE.md).
Para integrar sistemas externos (Grafana, scripts, CI/CD) sin usar una sesión de usuario, consulta la [Documentación de la API Pública](./docs/api-publica.md).

> ⚠️ **Estado: Beta.** Azkin está en desarrollo activo. Las funcionalidades principales operan de forma estable en uso diario, pero todavía faltan por probar en profundidad: casos límite de los distintos tipos de monitor (SNMP, Push Pasivo, DNS), volúmenes altos de monitores concurrentes, y varios flujos de administración (Viewers, respaldos, TLS) bajo condiciones reales de producción. Backend y frontend tienen tests automatizados (`node:test` y Vitest) que corren en la CI en cada push. Repórtanos cualquier bug que encuentres.
>
> 🚧 **Nuevo en 2.0, en validación:** la base pasa de MongoDB a SQLite (sin contenedor de base de datos; migración guiada desde 1.x) y llegan las alertas de CVE. Probado con la suite completa, un laboratorio de federación con 1.6.0 y 2.0 mezcladas y una migración real; pendiente de las instancias de producción.
>
> 🚧 **Recién implementado, en validación:** federación de hasta 5 instancias Azkin independientes en distintas ubicaciones geográficas (enrollment por token, comunicación mTLS por certificado autofirmado, sondeo periódico y vista "Por región/Combinado"), para comparar el estado de un mismo servicio visto desde varias regiones sin depender de un servidor central. Verificado end-to-end en local; pendiente de uso en producción real. Detalle en [ISSUES.md](./ISSUES.md), y [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) §14.

---

## ✨ Funcionalidades destacadas

- **Multi-administrador sin aislamiento por tenant:** todos los Admins comparten el mismo pool de monitores, canales de notificación y respaldos; cualquier Admin puede editar, resetear la contraseña, bloquear o eliminar la cuenta de otro Admin desde `/settings` (con protección de auto-bloqueo/auto-eliminación).
- **Viewers con permisos granulares:** cuentas de solo lectura con acceso a "todo", a un grupo específico o a un monitor puntual; incluyen un modo de sesión extendida (TV/Kiosko) con token de 1 año y una UI de fuentes/espaciados ampliados para pantallas grandes.
- **API pública con API Keys:** integra Azkin con sistemas externos vía `X-API-Key` (scopes `read`/`write`), sin depender de una sesión de usuario. Ver [`docs/api-publica.md`](./docs/api-publica.md).
- **Importación masiva de monitores (CSV):** carga por arrastrar y soltar con reporte de errores por fila, sin descartar el resto del lote ante una fila inválida.
- **Estado DEGRADADO y monitoreo adaptativo:** un monitor HTTP que responde con latencia alta, o que cae pero cuyo host sigue vivo a nivel de red (ping/TCP), se distingue de una caída total en vez de marcarse como DOWN puro; mientras está DOWN o DEGRADADO, el intervalo de chequeo se acelera automáticamente hasta que se recupera. Umbrales configurables desde `/settings`.
- **Módulo de Mantenimiento:** ventanas de silenciado de alertas con alcance granular (todo, un grupo, o monitores puntuales) y modo programado o inmediato — el heartbeat real se sigue registrando, solo se suprimen las notificaciones mientras la ventana está vigente.
- **Historial de auditoría ampliado:** registro y consulta desde `/settings` de tipos de acción administrativa (intentos de login, CRUD de monitores/notificaciones/viewers/admins/API Keys/mantenimiento, operaciones de respaldo), con el detalle de qué campos cambiaron en cada edición.
- **Notificaciones multicanal con plantillas:** email, Slack, Discord, Telegram y webhooks genéricos, con plantillas configurables por tipo de evento, cheatsheet de variables clickeable y selector de emojis.
- **Sesión segura:** el access token vive en memoria (nunca en `localStorage`); la sesión se renueva mediante una cookie `HttpOnly` de refresh, rotada en cada uso. Cada token lleva un claim `typ` (`access`/`refresh`) que impide usar uno en lugar del otro, y bloquear/eliminar una cuenta corta su acceso en la siguiente petición (no hay que esperar a que el token expire solo).
- **Hardening de seguridad:** batch de correcciones de una auditoría de seguridad completa — validación de certificado TLS restaurada en las alertas por email, contraseña actual exigida para cambiar la propia y protección contra IDOR al resetear la de otro Admin, escape de HTML/JSON/Markdown en informes y notificaciones, neutralización de inyección de fórmulas en CSV, credenciales SNMP enmascaradas para Viewers, cabeceras de seguridad (`helmet`) y contenedor backend sin privilegios de root. Detalle completo en [`ISSUES.md`](./ISSUES.md).
- **Modos Temáticos (plug-in):** easter egg configurable — cada modo es una carpeta de GIFs (`assets/huevo/<id>/`) descubierta en caliente por el backend, sin rebuild ni redeploy para agregar uno nuevo. En un gráfico de grupo, cada monitor sortea un GIF distinto del modo activo en vez de repetir siempre el mismo, priorizando destacar los monitores caídos/degradados. Admin puede habilitar/deshabilitar modos desde `/settings`.
- **Alertas de CVE (2.0):** inventario pasivo del software que corre en cada monitor HTTP/SNMP (servidor, CMS, plugins, librerías JS, sistema operativo) y aviso por correo y por los canales del monitor cuando aparece un CVE crítico que lo afecta. Fuentes: NVD, ENISA EUVD, catálogo KEV de CISA y, opcionalmente, OpenCTI. Panel `/security` con resumen, hallazgos, inventario y vista por sitio; viene apagado y se enciende en Ajustes → Seguridad (CVE). Cada monitor puede marcarse «Omitir análisis CVE» (sitios de terceros). Detalle en [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) §15.
- **Herramienta de Diagnóstico DNS:** consulta puntual desde el navbar (resolución directa y reversa, con servidor DNS a elección) para revisar un DNS aislado al vuelo sin crear un monitor — no persiste nada, disponible para cualquier rol logueado.

---

## 📸 Capturas de Pantalla

<table>
  <tr>
    <td align="center" width="50%">
      <img src="assets/Azkin_01_Dashboard_General_modo_claro.png" alt="Dashboard General — modo claro" width="100%"/>
      <br/><strong>Dashboard General — modo claro</strong>
    </td>
    <td align="center" width="50%">
      <img src="assets/Azkin_02_Dashboard_General_modo_oscuro.png" alt="Dashboard General — modo oscuro" width="100%"/>
      <br/><strong>Dashboard General — modo oscuro</strong>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src="assets/Azkin_03_Grafica_con_grupos.png" alt="Vista de grupo con gráfica comparativa de latencia" width="100%"/>
      <br/><strong>Vista de grupo — comparativa de latencia en tiempo real</strong>
    </td>
    <td align="center" width="50%">
      <img src="assets/Azkin_09_Dashboard_ingles.png" alt="Dashboard General en inglés" width="100%"/>
      <br/><strong>Soporte multi-idioma (Español/Inglés)</strong>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src="assets/Azkin_07_Configuracion_espanol.png" alt="Panel de Configuración en español" width="100%"/>
      <br/><strong>Configuración — canales de alerta, viewers, mantenimiento, Modos Temáticos y más</strong>
    </td>
    <td align="center" width="50%">
      <img src="assets/Azkin_08_Configuracion_ingles.png" alt="Panel de Configuración en inglés" width="100%"/>
      <br/><strong>Configuration — same panel, in English</strong>
    </td>
  </tr>
</table>

### 🎭 Modos Temáticos en acción

Cada modo sortea un GIF distinto por monitor dentro de un mismo gráfico de grupo — nada de ver el mismo personaje repetido en todas las líneas.

<table>
  <tr>
    <td align="center" width="33%">
      <img src="assets/modo-nyancat.png" alt="Modo NyanCat sobre el gráfico de un monitor" width="100%"/>
      <br/><strong>NyanCat</strong> (el clásico)
    </td>
    <td align="center" width="33%">
      <img src="assets/modo-sonic.png" alt="Modo Sonic — un personaje distinto por línea del grupo" width="100%"/>
      <br/><strong>Sonic</strong> — un personaje distinto por línea
    </td>
    <td align="center" width="33%">
      <img src="assets/modo-uma.png" alt="Modo Uma Musume — un personaje distinto por línea del grupo" width="100%"/>
      <br/><strong>Uma Musume</strong> — ídem, otro set de GIFs
    </td>
  </tr>
</table>

---

## 🛠️ Stack Tecnológico

- **Frontend:** Angular 22 (Signals, Components Standalone, ECharts, Tailwind CSS).
- **Backend:** Node.js (>= 24.13.0) + Express 5.x + TypeScript (Strict).
- **Base de Datos:** SQLite (`node:sqlite`, integrada en el backend: sin servidor de base de datos aparte).
- **Infraestructura:** Docker & Docker Compose.
- **Gestor de Paquetes:** pnpm (>= 11.21.0).

---

## 💻 Requisitos del Sistema

Calculados a partir de la arquitectura real del proyecto (2 contenedores: `azkin-back`, con la base SQLite, y `azkin-front`), no son valores genéricos.

| Recurso           | Mínimo                                                                                                                      | Recomendado                                                                           |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Sistema Operativo | Linux x86-64/ARM64 64 bits, o Windows/macOS con Docker Desktop                                                              | Linux 64 bits (Ubuntu 22.04+/Debian 12+), x86-64-v2 (ARM64: construir la imagen local) |
| CPU               | 1 vCPU                                                                                                                      | 2 vCPU                                                                                |
| RAM               | 1 GB                                                                                                                        | 2 GB                                                                                  |
| Almacenamiento    | 2 GB libres                                                                                                                 | 10 GB en SSD                                                                          |
| Red               | Salida a internet para HTTP/ICMP/TCP/DNS/SNMP y notificaciones; entrada solo por el puerto del frontend (ver detalle abajo) | Ídem + baja latencia interna (ya cubierta por `azkin-network`)                        |
| Software          | Docker Engine 24+ y Docker Compose v2                                                                                       | Docker Engine 24+ y Docker Compose v2                                                 |
| Escala soportada  | ~20-30 monitores, intervalo ≥ 60 s, un Admin                                                                                | Decenas-cientos de monitores, concurrencia por defecto (`AZKIN_CHECK_CONCURRENCY=50`) |

**Notas técnicas** (medido el 2026-12-13 sobre una instancia 2.0 con 21 monitores y las alertas de CVE encendidas):

- **Menos que 1.x:** sin el contenedor de MongoDB, los límites del compose suman 1,25 GB (backend 1 GB, frontend 256 MB), frente a ~3,25 GB en 1.x. En reposo el backend usa ~76 MB y el frontend ~17 MB.
- Las 2 imágenes se descargan en ~100 MB comprimidos (`azkin-backend` ~72 MB, `azkin-frontend` ~29 MB) y ocupan ~430 MB descomprimidas.
- La base es un archivo SQLite en `data/sqlite` (disco local; nunca NFS/SMB), con una copia diaria en `data/sqlite/backups` (7 por defecto, `AZKIN_DB_BACKUP_KEEP`). Cada heartbeat ocupa ~80 bytes: 100 monitores cada 60 s son ~350 MB a los 30 días, ~2,8 GB contando las 7 copias.
- Cada monitor Ping lanza un subproceso `ping` nativo por chequeo, y el motor corre hasta 50 chequeos en paralelo por defecto — ahí está el grueso del consumo de CPU, no en el proceso Node en sí. Las alertas de CVE suman poco: la detección corre una vez al día por monitor y la revisión de CVEs cada 2 h.
- Los heartbeats se conservan 30 días; lo vencido se purga solo, en tandas, cada 5 minutos.
- Solo hace falta Node.js `>= 24.13.0` / pnpm si se desarrolla fuera de Docker; para correr Azkin con `compose.yaml` no se instala nada más en el host.
- **Requisitos de red (qué pedirle a tu área de Redes):** tabla completa de puertos de entrada/salida, protocolos por tipo de monitor y por canal de notificación en [`docs/instalacion-docker.md`](./docs/instalacion-docker.md) §12.

---

## 📂 Estructura del Repositorio

- **[frontend](./frontend)**: Cliente SPA moderno en Angular 22 con panel de control en tiempo real, gráficas comparativas de latencia, heatmap de bloques de disponibilidad y administración premium de configuración.
- **[backend](./backend)**: Servidor API REST / WebSockets con motor de monitoreo concurrente mediante colas limitadas, máquina de reintentos, notificaciones multicanal, base SQLite integrada y detección de software para las alertas de CVE.

---

## 📚 Documentación

| Documento                                                  | Contenido                                                                                                                                     |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| [docs/instalacion-docker.md](./docs/instalacion-docker.md) | Manual de instalación con Docker: variables de entorno, producción, desarrollo con hot-reload, HTTPS (terminado en nginx), actualizar de 1.x a 2.0 (MongoDB → SQLite), respaldos, requisitos de red, problemas frecuentes. |
| [docs/publicacion-versiones.md](./docs/publicacion-versiones.md) | CI, versionado automático (`main` estable, `develop` de prueba) e imágenes publicadas en GHCR. |
| [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)             | Clean Architecture, bypass de Cloudflare WAF, Modos Temáticos, persistencia SQLite, autenticación, API pública, auditoría, federación, alertas de CVE. |
| [docs/api-publica.md](./docs/api-publica.md)               | Autenticación por `X-API-Key`, endpoints disponibles, gestión de keys, ejemplos `curl`.                                                       |
| `spec/` (local, no versionado en git)                      | Especificaciones funcionales por fase (Spec-Driven Development): modelo de datos, contratos de API, arquitectura.                             |
| [CHANGELOG.md](./CHANGELOG.md)                             | Historial de versiones (Keep a Changelog + SemVer).                                                                                           |
| [ISSUES.md](./ISSUES.md)                                   | Backlog de bugs, deuda técnica y hallazgos de auditoría, con su resolución documentada.                                                       |
| `.env.example` / `backend/.env.example`                    | Referencia completa de variables de entorno soportadas.                                                                                       |

---

## ⚡ Inicio Rápido (Docker)

La plataforma está completamente containerizada: `azkin-front` (nginx) y `azkin-back` (API y motor de monitoreo, con la base SQLite en `data/sqlite`), conectados por una red Docker dedicada (`azkin-network`). No hay servidor de base de datos aparte.

**¿Vienes de Azkin 1.x (MongoDB)?** Antes de levantar 2.0 hay que migrar los datos: sigue [«Actualizar de 1.x a 2.0»](./docs/instalacion-docker.md#7b-actualizar-de-1x-a-20-mongodb--sqlite). Si arrancas 2.0 sin migrar, el backend se detiene con un aviso en vez de arrancar vacío.

```bash
cp .env.example .env        # ajusta credenciales antes de levantar el entorno

# Producción con las imágenes publicadas en GHCR (versión según AZKIN_VERSION del .env)
docker compose pull && docker compose up -d

# Producción construyendo las imágenes en el servidor desde el código fuente
docker compose build --no-cache && docker compose up -d

# Desarrollo con hot-reload (Web en :4200)
docker compose -f compose.dev.yaml build --no-cache && docker compose -f compose.dev.yaml up -d
```

Guía completa (variables de entorno, verificación, HTTPS, respaldos, problemas frecuentes) en [`docs/instalacion-docker.md`](./docs/instalacion-docker.md).

---

## 🛡️ Seguridad y Auditoría

Este espacio está configurado bajo estándares de seguridad estrictos y es utilizado exclusivamente para monitoreo autorizado y auditorías de seguridad perimetral y disponibilidad de red.

_Diseñado bajo principios de Clean Architecture y Spec-Driven Development._

---

## 🏷️ Versiones y Tags

Azkin sigue **Versionado Semántico** y publica versiones en `CHANGELOG.md`.
La convención de tags recomendada en Git es:

- `vMAJOR.MINOR.PATCH` (ejemplo: `v2.0.0`); las versiones de prueba de `develop` son `vX.Y.Z-dev.N`

Comandos útiles para ver versiones por tag:

```bash
# listar tags
git tag

# listar tags con su mensaje/anotación
git tag -n

# ver detalle de una versión específica
git show v2.0.0

# comparar dos versiones
git diff v1.6.0..v2.0.0
```

Relación recomendada entre artefactos:

- Cada release en `CHANGELOG.md` debe tener su tag Git correspondiente.
- Si se publican imágenes Docker, usar el mismo tag de versión (por ejemplo `2.0.0`) para mantener trazabilidad.

### Línea 1.x (MongoDB)

Desde 2.0.0 Azkin usa SQLite. La última versión con MongoDB, 1.6.0, queda en la rama
[`release/1.x`](https://github.com/athomo001/azkin/tree/release/1.x) y en el tag `v1.6.0` (imágenes `ghcr.io/athomo001/azkin-*:1.6.0`). Esa rama no recibe
funciones nuevas. Para pasar de 1.x a 2.0 hay que migrar los datos una vez: ver
[`docs/instalacion-docker.md`](./docs/instalacion-docker.md) §7b.
