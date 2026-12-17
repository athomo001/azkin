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

## está pensada para ver el  uptime de varias páginas, servicios y redes, ver  caidas  (downtime), cuánto se demora en responder (latency)  y si se puede sus vulnes  si las web' comentan la version  en su cabezeras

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
> 🚧 **Recién implementado, en validación:** federación de hasta 5 instancias Azkin independientes en distintas ubicaciones geográficas (enrollment por token, comunicación mTLS por certificado autofirmado, sondeo periódico y vista "Por región/Combinado"), para comparar el estado de un mismo servicio visto desde varias regiones sin depender de un servidor central. Verificado end-to-end en local; pendiente de uso en producción real. Detalle en [ISSUES.md](./ISSUES.md), y [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) §14.

---

## ✨ Funcionalidades destacadas

- **Alertas de CVE (nuevo en 2.0):** inventario pasivo del software y versión detrás de cada monitor HTTP/HTTPS y SNMP, cruzado con **NVD**, **ENISA EUVD**, **CISA KEV** y **OpenCTI** opcional. Muestra tanto los hallazgos críticos que superan el umbral CVSS configurable (con alertas por correo, eventos `CVE_CRITICAL` e informes PDF/email) como las vulnerabilidades normales bajo el umbral, con vista de solo lectura para Viewers y opción por sitio para omitir el análisis. Panel `/security`; se configura en **Configuración → Seguridad (CVE)**. Ver [detalle abajo](#-módulo-de-seguridad-cve-detección-pasiva-y-análisis-de-vulnerabilidades) y [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) §15.
- **Estado DEGRADADO y monitoreo adaptativo:** distingue una respuesta lenta o un servicio caído con el host vivo de una caída total, y acelera los chequeos hasta que se recupera.
- **Notificaciones multicanal:** email, Slack, Discord, Telegram y webhooks, con plantillas por tipo de evento.
- **Mantenimiento:** ventanas programadas o inmediatas que silencian alertas (todo, un grupo o monitores puntuales) sin dejar de registrar.
- **Informes de disponibilidad:** PDF programados por correo, en la zona horaria de cada informe.
- **Federación multi-región:** hasta 5 instancias comparan el estado de un mismo servicio visto desde distintos lugares, sin servidor central.
- **Usuarios:** varios Admins con el mismo pool de monitores, y Viewers de solo lectura por todo, grupo o monitor, con modo TV/Kiosko.
- **API pública con API Keys** (`read`/`write`) para Grafana, scripts o CI. Ver [`docs/api-publica.md`](./docs/api-publica.md).
- **Respaldos cifrados e importación masiva:** respaldo completo con frase de paso, exportación de activos entre instancias y alta por CSV.
- **Seguridad:** sesión con token en memoria y refresh rotado, bloqueo ante fuerza bruta, secretos cifrados en reposo, política de salida y auditoría de cada acción administrativa.
- **Extras:** diagnóstico DNS desde el navbar y Modos Temáticos (GIFs que se agregan sin redeploy).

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

### 🔐 Módulo de Seguridad (CVE): detección pasiva y análisis de vulnerabilidades

Sobre tus propios monitores HTTP/HTTPS y SNMP, Azkin construye un inventario de software y cruza sus versiones contra bases públicas de vulnerabilidades, diferenciando entre **alertas críticas** (sobre el umbral CVSS configurado en Ajustes) y **vulnerabilidades normales** (por debajo del umbral, visibles para seguimiento sin generar ruido de alertas).

<table>
  <tr>
    <td align="center" width="50%">
      <img src="assets/Azkin_10_Seguridad_CVE_resumen.png" alt="Módulo de Seguridad (CVE) — Resumen con servicios de ejemplo" width="100%"/>
      <br/><strong>Resumen (<code>/security</code>) — servicios de ejemplo (<code>Portal Demo</code> / <code>Tienda Web</code>)</strong><br/>
      <sub>KPIs ajustados al umbral configurado (<code>≥ 7.0</code>): tabla superior con CVEs críticos/altos sobre el umbral y tabla inferior con todos los CVEs abiertos, incluidos los normales bajo el umbral.</sub>
    </td>
    <td align="center" width="50%">
      <img src="assets/Azkin_12_Seguridad_Hallazgos.png" alt="Módulo de Seguridad (CVE) — Detalle de Hallazgos" width="100%"/>
      <br/><strong>Hallazgos (<code>/security</code>) — gestión y evidencia de cada CVE</strong><br/>
      <sub>Filtros por estado, grupo, score mínimo y catálogo KEV, puntuación CVSS, código <code>EUVD</code>, <code>EPSS</code>, indicador <code>Posible backport</code> y acciones (Marcar visto / Ignorar).</sub>
    </td>
  </tr>
  <tr>
    <td align="center" colspan="2">
      <img src="assets/Azkin_11_Seguridad_Por_sitio.png" alt="Módulo de Seguridad (CVE) — Inventario y hallazgos por sitio" width="75%"/>
      <br/><strong>Por sitio (<code>/security</code>) — inventario detectado y hallazgos del servicio</strong><br/>
      <sub>Componentes (<code>AUTO</code> / <code>CONFIRMED</code> / <code>SUGGESTED</code>), evidencia técnica (<code>http_header</code>), alta manual / herencia y toggle para incluir hallazgos bajo el umbral.</sub>
    </td>
  </tr>
</table>

**Qué incluye esta capacidad:**

- **Detección pasiva programada (cada 24 h) y bajo demanda:** inspecciona cabeceras HTTP, meta tags, comentarios HTML, cookies y hasta 20 recursos JS/CSS (`Range` de primeros bytes), además de `sysDescr` en SNMP v1/v2c.
- **Gestión de inventario:** clasifica en `AUTO` (versión exacta + CPE resuelto) y `SUGGESTED` (solo producto o sin vendor claro), permite **alta manual**, **heredar componentes de otro sitio** (útil para paneles o servicios internos) y marcar monitores externos con **Omitir análisis CVE**.
- **Múltiples fuentes y umbral dinámico:** consulta **NVD** (con o sin API key), **ENISA EUVD** (en paralelo o respaldo, añadiendo IDs `EUVD-*`), catálogo **CISA KEV** (explotación activa) y **OpenCTI** opcional; además se puede incluir en los **informes programados (correo/PDF)** filtrando por severidad mínima CVSS y consultarse por **Viewers** en modo solo lectura sobre sus sitios asignados.

**Limitaciones reales a tener en cuenta:**

- **Es análisis pasivo, no un escáner activo ni pentest:** Azkin no ejecuta ataques, fuzzing, pruebas autenticadas ni escaneo de puertos; solo evalúa software cuyas cabeceras, banners de assets o metadatos sean observables públicamente.
- **Servidores ocultos detrás de WAF, CDN o proxies:** si el sitio omite la versión en cabeceras/assets (ej. `Server: nginx` sin número, Cloudflare ocultando el origen) o usa componentes de backend que no se exponen al cliente (bases de datos, runtimes, librerías internas), el componente queda como `SUGGESTED` sin versión o requiere **alta manual / herencia** para cruzar CVEs.
- **Falsos positivos por *backports* de distribuciones Linux:** paquetes mantenidos por Debian/Ubuntu/RHEL suelen corregir vulnerabilidades manteniendo el número de versión original; el cruce por CPE puede reportarlos como vulnerables (`backportPossible`) hasta que el Admin los revise y marque como ignorados con motivo.
- **Tipos de monitor cubiertos:** la detección automática solo corre en monitores **HTTP/HTTPS** y **SNMP v1/v2c** (no en Ping, TCP/UDP, DNS ni Push pasivo, donde solo aplica carga manual).
- **Cuotas y alcance de APIs externas:** NVD sin API key limita las consultas a 1 cada 6 segundos (0,6 s con API key); búsquedas muy genéricas en EUVD pueden fallar si superan su límite de paginación cuando falta fabricante. Los avisos obligatorios por correo requieren configurar el **SMTP de Aplicación**.

> [!WARNING]
> **¿Tu web aparece sin vulnerabilidades (`0` CVEs) y pasa por un CDN o WAF?**
>
> **Que Azkin muestre `0` CVEs no garantiza que el servidor esté libre de fallos si hay un intermediario delante.** Redes como **Cloudflare, Akamai, Amazon CloudFront, Imperva, Sucuri, Fastly o Vercel** reemplazan cabeceras del origen (`Server`), cachean respuestas sin metadatos o bloquean peticiones automatizadas con retos anti-bot (`HTTP 403/429/503`). Sin versión visible, Azkin **no puede cruzar CVEs** y el propio detalle del monitor te avisará indicando el CDN detectado.
>
> **Si quieres que Azkin detecte las versiones desde Internet, la pelota está del lado de tu CDN/WAF:**
> - **Lista blanca por IP:** agrega la IP pública de tu servidor Azkin en la *whitelist* / regla **Skip** del WAF (Cloudflare Custom Rules, Akamai Bot Manager, AWS WAF, etc.) para omitir retos anti-bot y bloqueo de inspección.
> - **Regla por cabecera secreta:** configura en tu CDN una excepción para una cabecera privada (ej. `X-Azkin-Check: <secreto>`) e inclúyela en **Cabeceras HTTP** al editar el monitor en Azkin.
> - **Exposición de cabeceras:** si el proxy/CDN elimina cabeceras de versión o reescribe `Server`, deberás permitirlas hacia tu monitor (o aceptar que no habrá detección pasiva externa).
>
> **Alternativa segura sin exponer versiones públicas:** apunta un monitor a la **URL interna directa** del servicio y usa **Heredar de otro sitio** en `Seguridad (CVE) → Por sitio`, o carga el stack con **+ Alta manual**.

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

**Notas técnicas** (medido sobre una instancia real con 21 monitores y las alertas de CVE encendidas):

- **Consumo contenido:** los límites del compose suman 1,25 GB (backend 1 GB, frontend 256 MB). En reposo el backend usa ~76 MB y el frontend ~17 MB.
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
| [docs/instalacion-docker.md](./docs/instalacion-docker.md) | Manual de instalación con Docker: variables de entorno, producción, desarrollo con hot-reload, HTTPS (terminado en nginx), respaldos, requisitos de red, problemas frecuentes. |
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

```bash
cp .env.example .env        # ajusta credenciales antes de levantar el entorno

# Producción con las imágenes publicadas en GHCR (versión según AZKIN_VERSION del .env)
docker compose pull && docker compose up -d

# Producción construyendo desde código fuente local (SIN `pull`, para cambios propios o aún no publicados en GHCR)
docker compose build --no-cache && docker compose up -d --force-recreate

# Desarrollo con hot-reload (Web en :4200)
docker compose -f compose.dev.yaml build --no-cache && docker compose -f compose.dev.yaml up -d
```

> ⚠️ Si modificaste el código o compilas desde fuente, **no corras `docker compose pull`** porque sobrescribe tu compilación local con la imagen de GHCR. Guía completa (variables de entorno, compilación local, verificación, HTTPS, respaldos, problemas frecuentes) en [`docs/instalacion-docker.md`](./docs/instalacion-docker.md).

---

## 🛡️ Seguridad y Auditoría

Este espacio está configurado bajo estándares de seguridad estrictos y es utilizado exclusivamente para monitoreo autorizado y auditorías de seguridad perimetral y disponibilidad de red.

*Diseñado bajo principios de Clean Architecture y Spec-Driven Development.*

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
git diff v2.0.0..v2.1.0
```

Relación recomendada entre artefactos:

- Cada release en `CHANGELOG.md` debe tener su tag Git correspondiente.
- Si se publican imágenes Docker, usar el mismo tag de versión (por ejemplo `2.0.0`) para mantener trazabilidad.
