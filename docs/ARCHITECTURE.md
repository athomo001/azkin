# Documentación Técnica de Azkin

Este documento detalla la arquitectura, el diseño del sistema y el funcionamiento de los componentes clave de **Azkin**.

---

## 🏛️ Arquitectura General

Azkin está diseñado bajo los principios de **Clean Architecture** en el backend y **Arquitectura Reactiva Declarativa (Signals)** en el frontend.

```mermaid
graph TD
    Client[Cliente Angular 22] -- HTTP/REST --> API[API Express Gateway]
    Client -- WebSockets --> WSS[Socket.io Gateway]
    API -- Casos de Uso --> App[Capa de Aplicación]
    WSS -- Eventos Live --> App
    App -- Entidades --> Domain[Capa de Dominio]
    App -- Persistencia --> DB[(SQLite)]
    App -- Notificaciones --> SMTP[Servidor SMTP]
    App -- Checkers --> Network[Red / Internet]
```

---

## 1. Backend: Clean Architecture & DDD

El backend está estructurado en capas desacopladas para facilitar la testabilidad y el mantenimiento:

### Capa de Dominio (`src/domain`)
* Contiene el núcleo del negocio libre de dependencias externas (sin frameworks ni ORMs).
* **Entidades:** `User`, `Monitor`, `Heartbeat`.
* **Value Objects:** `MonitorStatus` (UP, DOWN, PENDING, MAINTENANCE, DEGRADED — ver §12 y §13) y `MonitorType` (http, ping, port, dns, push, snmp).
* **Errores de Dominio:** Base común para manejar excepciones de negocio con traducción HTTP directa.

### Capa de Aplicación (`src/application`)
* Orquesta el flujo de datos desde y hacia el dominio.
* **Casos de Uso:** Registro, Login, CRUD de Monitores, obtención de estadísticas e históricos.
* **Motor de Ejecución (`ExecuteCheck`):** Evalúa el estado de red de cada monitor. Posee una lógica de reintentos configurables e intervalo de reintento antes de declarar un estado `DOWN` definitivo.
* **Puertos:** Interfaces de los repositorios y servicios externos (SMTP, sockets).

### Capa de Infraestructura (`src/infrastructure`)
* Implementa las interfaces de la capa de aplicación con tecnologías específicas:
  * **Persistencia:** SQLite (`node:sqlite`) con repositorios `Sqlite*Repository`, uno por puerto (ver §5). Los heartbeats se conservan 30 días y se purgan en tandas.
  * **Checkers:** Estrategias específicas de ping, sockets TCP, DNS, SNMP y peticiones HTTP.
  * **Concurrencia (`p-limit`):** Controla que las verificaciones simultáneas no saturen el host de red.
  * **Scheduler:** Programador recursivo en memoria (`setTimeout`) que encola las tareas a intervalos regulares sin dependencias de sistemas externos de colas.

---

## 2. Detección y Bypass de Cloudflare WAF

Las comprobaciones a servicios detrás de Cloudflare WAF suelen ser rechazadas con respuestas `403 Forbidden` o `503 Service Unavailable` si provienen de bots. Azkin posee una regla heurística para evitar falsas alarmas:

```mermaid
sequenceDiagram
    participant Checker as HTTP Checker
    participant CF as Cloudflare WAF
    participant Origin as Servidor de Origen
    
    Checker->>CF: Petición HTTP (Ping)
    CF-->>Checker: 403/503 (Bloqueo Bot) + cabecera (server: cloudflare)
    Note over Checker: ¿Responde Cloudflare y no el origen?
    Note over Checker: OK = true (Operativo tras WAF)
```

1. **Captura de Cabeceras:** Se analizan las cabeceras de respuesta del servidor buscando `server: cloudflare`, `cf-ray` o `cf-cache-status`.
2. **Evaluación de Estado:** Si se recibe un código de error de cliente/servidor (`403` o `503`) pero proviene de la red perimetral de Cloudflare, se infiere que el proxy perimetral está en línea (lo que descarta caídas del servidor de origen).
3. **Respuesta:** El estado del monitor se marca como **UP (Operativo)** bajo el mensaje especial `Operativo (CF WAF - [status])`.

### 2.1 Flujo real de "sitio vivo", latencia, SSL y WHOIS

Para monitores `type: "http"`, Azkin **no ejecuta `curl`/`wget`** en cada ciclo ni mezcla todos los checkers al mismo tiempo. El flujo real del `HttpChecker` es:

```mermaid
flowchart TD
  A[Scheduler dispara check] --> B[HttpChecker inicia medicion]
  B --> C{Target es HTTPS}
  C -->|Si| D[Consulta SSL con tls.connect]
  D --> E{Cache SSL menor a 24h}
  E -->|Si| F[Usa certExpiry y certExpiryAt cacheados]
  E -->|No| G[Renueva SSL y guarda cache 24h]
  C -->|No| H[Salta metadata SSL]

  B --> I{Dominio elegible RDAP}
  I -->|Si| J[Consulta RDAP dominio]
  J --> K{Cache dominio menor a 24h}
  K -->|Si| L[Usa domainExpiry cacheado]
  K -->|No| M[Renueva domainExpiry y guarda cache 24h]
  I -->|No| N[domainExpiry null]

  F --> O[undici.fetch con timeout 15s]
  G --> O
  H --> O
  L --> O
  M --> O
  N --> O

  O --> P{HTTP menor a 400 o edge WAF permitido}
  P -->|Si| Q[Estado UP o DEGRADED por latencia]
  P -->|No| R[Estado PENDING o DOWN segun reintentos]

  Q --> S[Guardar heartbeat en SQLite]
  R --> S
  S --> T[Emitir heartbeat por Socket.io]
  T --> U[Frontend actualiza grafico de latencia con ping]
```
### 2.2 Diagrama de flujo de revisión

```mermaid
sequenceDiagram
  autonumber
  participant SCH as Scheduler
  participant HC as HttpChecker
  participant TLS as Endpoint TLS
  participant RDAP as RDAP
  participant WEB as Pagina objetivo
  participant APP as ExecuteCheck
  participant DB as SQLite Heartbeats
  participant RT as Socket.io
  participant FE as Frontend Dashboard

  SCH->>HC: Ejecutar check HTTP del monitor
  Note over HC: Inicia medicion de latencia total

  alt Target HTTPS
    HC->>TLS: tls.connect para leer certificado
    alt Cache SSL vigente menor a 24h
      HC-->>HC: Reusa certExpiry y certExpiryAt
    else Cache vencida
      TLS-->>HC: Fecha de expiracion cert
      HC-->>HC: Actualiza cache SSL 24h
    end
  end

  alt Dominio apto para RDAP
    HC->>RDAP: GET /domain para expiracion
    alt Cache dominio vigente menor a 24h
      HC-->>HC: Reusa domainExpiry
    else Cache vencida
      RDAP-->>HC: Eventos/fecha expiracion
      HC-->>HC: Actualiza cache dominio 24h
    end
  end

  HC->>WEB: undici.fetch con timeout y headers
  WEB-->>HC: HTTP status y body
  HC-->>APP: ok/ping/msg/certExpiry/certExpiryAt/domainExpiry

  APP-->>APP: Aplica reintentos y estado final
  APP->>DB: Guarda heartbeat
  APP->>RT: Publica evento heartbeat
  RT-->>FE: Push en tiempo real
  FE-->>FE: Actualiza estado y grafico de latencia
```

* **Disponibilidad web (vivo/caído):** usa `undici.fetch()` contra el `target` con timeout del motor (`15s` por defecto), redirects y headers HTTP controlados.
* **Latencia HTTP:** se mide como `performance.now()` antes/después del `fetch`; ese valor se guarda en `heartbeat.ping` (ms).
* **SSL (si el target es HTTPS):** abre handshake TLS nativo (`tls.connect`) para leer el certificado remoto (`valid_to`), calcular `certExpiry` (días) y `certExpiryAt` (fecha/hora exacta).
* **Dominio (WHOIS/RDAP):** consulta RDAP (`https://rdap.org/domain/...`) para estimar `domainExpiry` (días restantes del dominio).

Puesto en palabras: cuando Azkin revisa una página web, primero toma la configuración del monitor HTTP y decide qué metadata complementaria vale la pena consultar. Si la URL usa HTTPS, intenta leer el certificado remoto para saber cuántos días faltan para que venza y cuál es su fecha exacta de expiración. Si el hostname corresponde a un dominio público apto para RDAP, intenta obtener también la expiración del dominio. Después de eso ejecuta la petición HTTP real contra la página, mide cuánto tardó, interpreta el código de respuesta y recién ahí decide si el resultado final es `UP`, `DEGRADED`, `PENDING` o `DOWN`. Ese resultado se guarda como heartbeat y se empuja al frontend para refrescar el estado y el gráfico de latencia.

### 2.3 Ejemplo de uso

Ejemplo narrado de un ciclo completo: supongamos un monitor configurado contra `https://www.wikipedia.org/`, con intervalo de 30 segundos. En el primer ciclo del día, Azkin arranca el check, detecta que la URL es HTTPS y abre una conexión TLS para leer el certificado del sitio. Si logra leerlo, calcula por ejemplo que faltan `45` días para expirar y guarda también la fecha exacta, algo como `2026-09-26 12:00 UTC`. Luego detecta que `wikipedia.org` es un dominio público y consulta RDAP para estimar su expiración de dominio; si el registry responde, guarda ese valor en cache. Recién después ejecuta la petición HTTP principal con `undici.fetch()`, por ejemplo recibe `200 OK` en `412 ms`, marca el monitor como `UP`, persiste un heartbeat con `ping: 412`, `certExpiry: 45`, `certExpiryAt: ...` y `domainExpiry: ...`, y emite ese evento por Socket.io. En el siguiente ciclo, 30 segundos después, Azkin vuelve a consultar la página para saber si sigue viva y cuánto tarda, pero ya no vuelve a hacer la consulta SSL ni RDAP si la cache diaria sigue vigente; reutiliza esos datos y solo repite la parte estrictamente necesaria para disponibilidad y latencia.

Si en vez de `200 OK` esa misma página respondiera, por ejemplo, `429` desde Cloudflare con headers del edge, Azkin no la marcaría como caída automática: interpretaría que el borde de Cloudflare está vivo y devolvería un estado operativo especial. Si tardara demasiado pero alcanzara a responder, podría marcarla como `DEGRADED`. Si agotara timeout o reintentos, recién entonces la declararía `DOWN`.

Política anti-saturación para metadata (SSL/WHOIS-RDAP):
`certExpiry`/`certExpiryAt` y `domainExpiry` se cachean en memoria por **24 horas** por host/dominio. Los checks cada 20-30 segundos siguen midiendo disponibilidad/latencia, pero **no repiten WHOIS/RDAP ni handshake SSL completo cada vez**. Si falla una renovación de cache, se reutiliza el último valor disponible (best-effort) sin tumbar el check de uptime.

Qué sí usa otros checkers:
`PingChecker` (`ping`) y `PortChecker` (TCP) son tipos de monitor distintos. En HTTP, solo se usan como heurística puntual post-caída (estado DEGRADADO), no en paralelo por cada request exitosa.

---

## 3. Frontend: Estado Reactivo Angular 22

La SPA del frontend está estructurada de forma moderna sin módulos clásicos (Standalone Components) y maneja el estado de forma síncrona/reactiva mediante **Signals**:

### Arquitectura de Componentes
* **Dashboard (`/dashboard`):** Vista consolidada. Consume un listado reactivo de monitores que se auto-actualiza vía WebSockets cuando ocurren cambios en el backend.
* **Settings (`/settings`):** Panel de administración unificado estructurado en sub-pestañas mediante un selector de estado síncrono. Permite configurar SMTP, Viewers y Respaldos JSON.

### Visualización y Gráficas (ECharts)
* **Combined Latency Chart:** Compara las latencias en tiempo real de todos los elementos pertenecientes a un mismo grupo jerárquico.
* **Uptime Blocks:** Heatmap visual del historial de los últimos 30 chequeos de un monitor específico.
* **Origen de datos:** la línea de latencia se alimenta desde `heartbeat.ping` (REST inicial + eventos Socket.io); si un heartbeat viene sin ping (`null`), ese punto no dibuja latencia útil.

### Descomposición de `dashboard.ts` y `settings.ts`

Ambos eran originalmente componentes "Dios" (`dashboard.ts` ~2300 líneas, `settings.ts` ~1180
líneas) mezclando varios dominios funcionales no relacionados en una sola clase. Se descompusieron
por fases en subcomponentes presentacionales, manteniendo el componente original como orquestador
delgado:

**`SettingsComponent` (171 líneas, orquestador de pestaña activa + restauración de `?tab=`)**
delega cada dominio a un subcomponente propio:

| Subcomponente | Pestaña / dominio |
|---|---|
| `SystemPanelComponent` | SMTP de Aplicación, Motor de Monitoreo (umbrales DEGRADADO/polling adaptativo) y generador de `AZKIN_TLS_ENCRYPTION_KEY` (cifrado en reposo de la federación de instancias) |
| `AuditLogPanelComponent` | Consulta del historial de auditoría (`GET /api/v1/audit-log`), incluyendo el diff de campos modificados |
| `ApiKeysPanelComponent` | Generación, listado, revocación y borrado permanente de API Keys |
| `BackupsPanelComponent` | Respaldos JSON, restauración, purga de instancia e importación masiva de monitores vía CSV |
| `ViewersPanelComponent` | Gestión de cuentas Viewer y de otras cuentas Admin |
| `AlertsPanelComponent` | Canales de notificación y plantillas por evento |
| `MaintenancePanelComponent` | Ventanas de mantenimiento (silenciado de alertas), ver §12 |

**`DashboardComponent` (1580 líneas, bajó desde 2291)** extrajo:

* `QuickStatsPanelComponent` — KPIs e incidentes recientes.
* `DashboardNavbarComponent` — logo, selector de tema/idioma, Nyan Cat, logout.
* `MonitorFormComponent` — slide-over de alta/edición de monitor (las 6 variantes de tipo).

**Remanente sin extraer, documentado en [ISSUES.md](../ISSUES.md):** los gráficos ECharts
(`initChart`/`updateChart`/`initGroupChart`/`updateGroupChart`), el panel de detalle de
monitor/grupo que los aloja y el árbol de monitores del sidebar siguen dentro de
`DashboardComponent` — comparten estado en vivo (`selectedMonitor`/`selectedGroup`/
`historyPoints`/`groupHistoryMap`) con el handler de heartbeats de Socket.io y el efecto Nyan Cat
embebido en las opciones de ECharts, por lo que su extracción se dejó para una sesión con QA visual
en navegador.

### Componentes y servicios compartidos nuevos

Viven en `shared/components` y `core/services`
para reutilizarse fuera de Settings/Dashboard:

* **`ConfirmService` + `ConfirmModalComponent`** — reemplaza los `confirm()` nativos del navegador
  por un modal de confirmación programático (`confirmService.ask(...)` devuelve una `Promise<boolean>`).
* **`ToastService` + `ToastComponent`** — notificaciones no bloqueantes (éxito/error/info) para
  reemplazar los `alert()` nativos restantes.
* **`ChangePasswordModalComponent`** — flujo de cambio de contraseña unificado, reutilizado tanto
  desde `/profile` como desde la gestión de otras cuentas Admin/Viewer en `/settings`.
* **`EmojiPickerComponent`** — selector de emojis reutilizado en el editor de plantillas de
  notificación (`AlertsPanelComponent`).

---

## 4. Modo Nyan Cat (Easter Egg)

El modo Nyan Cat se renderiza directamente sobre las curvas de latencia de ECharts:

1. **Ubicación Dinámica:** En lugar de poblar la gráfica con múltiples gatos, el sistema inyecta un objeto de punto de datos personalizado **únicamente en la coordenada final (más actual)** de la serie temporal:
   ```ts
   // Solo el último punto del array de latencias contiene el símbolo personalizado
   if (index === data.length - 1) {
     return { value: val, symbol: nyanCatGif, symbolSize: [85, 52] };
   }
   ```
2. **Dibujado:** Los demás puntos se configuran con `symbol: 'none'`. Como resultado, a medida que el gráfico de latencia avanza con nuevos pings en tiempo real, el Nyan Cat "vuela" y escala su altura según los milisegundos reales.
3. **Efecto Reactivo:** Un Angular `effect()` observa los cambios de configuración. Al activar el modo, la instancia de ECharts se redibuja inmediatamente sin recargar la página.

---

## 5. Persistencia en SQLite

Desde 2.0 la base es un archivo SQLite por instancia (`data/sqlite/azkin.db`), abierto con
`node:sqlite` dentro del proceso del backend: no hay servidor de base de datos aparte.

| Decisión | Motivo |
|---|---|
| `node:sqlite` detrás de un adaptador propio (`SqliteDb`) | Sin contenedor ni dependencias nativas, con un consumo de RAM de decenas de MB. Si hiciera falta, se puede cambiar a `better-sqlite3` sin tocar los repositorios |
| Un archivo por instancia, modo WAL | Cada instancia tiene su propia base; la federación va por HTTP. WAL deja leer mientras se escribe. Requiere disco local (nunca NFS/SMB) |
| IDs de 24 caracteres hexadecimales (el formato de ObjectId) | Los datos migrados desde 1.x conservan sus IDs: URLs, API keys, respaldos descargados y vínculos de federación no cambian |
| Fechas en milisegundos UTC (`INTEGER`) | Misma precisión que en 1.x: los cursores `since` de la federación comparan igual |
| Solo cambia `infrastructure/persistence/` | Los puertos `I*Repository` de `application/` son los mismos; los casos de uso no saben qué motor hay debajo |
| El protocolo HTTP de federación no cambia | Una instancia 2.x federa con una 1.x durante la actualización |

* **Esquema:** migraciones numeradas en `persistence/sqlite/migrations/` (`001-initial.sql` con las colecciones de 1.x; `002`–`005` con las tablas de las alertas de CVE, ver §15), aplicadas al arrancar y registradas en `schema_migrations`.
* **Operaciones atómicas:** lo que en 1.x eran operaciones atómicas de Mongo (rotar una sesión, consumir un token, contar intentos, reclamar un informe) es un único `UPDATE`/`DELETE … RETURNING` condicional o una transacción.
* **Purga y mantenimiento** (`database-jobs.ts`): lo vencido (heartbeats > 30 días, sesiones, tokens, contadores de intentos, trazas de debug) se borra en tandas cada 5 minutos, sin bloquear el event loop; la auditoría tiene su propia purga diaria según `AZKIN_AUDIT_RETENTION_DAYS`. Mantenimiento diario a las 03:23 y copia diaria de la base a las 03:41 (hora del servidor; UTC en Docker) en `backups/`, con la API de backup de SQLite, conservando `AZKIN_DB_BACKUP_KEEP` copias.
* **Guardia de arranque:** si la base no existe y `AZKIN_MONGO_URI` está definida (una instalación 1.x sin migrar), el backend no arranca en vez de crear una base vacía.
* **Migración desde 1.x:** `scripts/migrate-mongo/` lee Mongo con el driver oficial (solo lectura), copia, verifica y recién entonces deja la base en su lugar (spec 10 §5). Se retira en 2.1.0.

---

## 6. Autenticación de sesión: access token en memoria + refresh cookie

Azkin usa un modelo híbrido JWT + cookie `HttpOnly`, no bearer-token puro ni cookies puras:

```mermaid
sequenceDiagram
    participant SPA as Angular SPA
    participant API as Backend Express
    participant DB as SQLite

    SPA->>API: POST /auth/login (credenciales)
    API->>DB: Verifica hash de contraseña
    API-->>SPA: 200 { token, user } + Set-Cookie: refreshToken (HttpOnly, 7d/1a)
    Note over SPA: access token se guarda solo en memoria (nunca localStorage)
    SPA->>API: Requests subsiguientes con Authorization: Bearer <token>
    Note over SPA,API: Al recargar la página, o si el access token expira (401)...
    SPA->>API: POST /auth/refresh (sin body; el navegador envía la cookie)
    API->>API: Verifica y rota el refresh token
    API-->>SPA: 200 { token, user } + Set-Cookie: refreshToken (rotado)
    SPA->>API: POST /auth/logout
    API-->>SPA: 200 + Set-Cookie: refreshToken="" (expirada)
```

* **Access token:** JWT de vida corta (`AZKIN_JWT_EXPIRES_IN`, default 2 h; 1 año para sesiones `isTvSessionEnabled`), viaja en el header `Authorization: Bearer` y vive **solo en memoria** en el cliente (`AuthService`), nunca en `localStorage`/`sessionStorage` — mitiga el robo de sesión vía XSS.
* **Refresh token:** JWT de vida larga (7 días, 1 año en sesiones TV), persistido como cookie `refreshToken` (`HttpOnly`, `SameSite=Lax`, `path=/api/v1/auth`), inaccesible a JavaScript. Se rota en cada uso de `POST /auth/refresh`.
* **Rehidratación tras recargar la página:** como el access token no sobrevive un refresh completo del navegador (vive en memoria), el `authGuard` del frontend llama automáticamente a `POST /auth/refresh` si no encuentra sesión activa; si la cookie es válida, la sesión se restaura sin pedir credenciales de nuevo.
* **Cuentas bloqueadas:** `login` y `refresh` verifican `user.isBlocked` y responden `403 ACCOUNT_BLOCKED`, cerrando la sesión de un Admin bloqueado por otro Admin de forma inmediata en su próximo refresh.
* **Sin revocación server-side de JWT ya emitidos:** al ser stateless, un access token filtrado sigue siendo válido hasta su propio `exp` (ventana corta, 2 h). `logout` solo limpia la cookie de refresh — evita que la sesión se *renueve*, no invalida el access token ya emitido.

## 7. API pública (API Keys)

Para integrar sistemas externos sin usar una sesión de usuario, Azkin expone un prefijo de rutas
alternativo autenticado por API Key:

* **Prefijo:** `/api/public/v1/monitors`, montado sobre el **mismo** `MonitorController`/`monitorRoutes`
  que usa la sesión normal — cero duplicación de lógica de negocio, solo cambia el middleware de
  autenticación (`apiKeyAuth` en vez de `authGuard`).
* **Autenticación:** header `X-API-Key`. La key se hashea con SHA-256 antes de comparar/persistir —
  nunca se guarda en claro. El valor completo solo se muestra una vez, al crearla.
* **Scopes:** `read` (habilita `GET`) y `write` (habilita `POST`/`PUT`/`PATCH`/`DELETE`), verificados
  por método HTTP en el middleware.
* **Gestión de keys:** `POST/GET /api/v1/api-keys`, `DELETE /api/v1/api-keys/:id` (requieren sesión de
  Admin), UI en `/settings` → pestaña **API**.

Ver [`docs/api-publica.md`](./api-publica.md) para el contrato completo y ejemplos `curl`.

## 8. Gestión multi-administrador y auditoría

Consistente con el diseño "sin aislamiento por tenant" (todos los Admins comparten el mismo pool
global de monitores/canales/respaldos, ver §3 del modelo de datos): cualquier Admin autenticado
puede administrar las cuentas de **otros** Admins (editar email, resetear contraseña, bloquear,
eliminar), con protección explícita contra auto-bloqueo/auto-eliminación accidental en el propio
caso de uso (`actorId === targetId` → `ForbiddenError`).

Un amplio inventario de acciones administrativas (~39 tipos, ver tabla abajo) se registra en una
tabla de auditoría (`IAuditLogRepository`) y es consultable desde `/settings` → pestaña
**Auditoría** o `GET /api/v1/audit-log`. No existe una lista central de tipos de acción (son
strings sueltos, convención `RECURSO_VERBO`): cada caso de uso que necesita auditar algo recibe
`IAuditLogRepository` por constructor y llama `.record({ actorId, action, targetType, targetIds?,
metadata? })` justo antes de retornar.

| Área | Acciones auditadas |
|---|---|
| Autenticación | `LOGIN_SUCCESS`, `LOGIN_FAILED` (contraseña incorrecta o identificador inexistente), `LOGIN_BLOCKED` |
| Monitores | `MONITOR_CREATE`/`UPDATE`/`DELETE`, `MONITORS_BULK_DELETE`, `MONITORS_BULK_ASSIGN_NOTIFICATION`, `MONITORS_CSV_IMPORT`, `MONITORS_ASSETS_IMPORT` |
| Notificaciones | `NOTIFICATION_CREATE`/`UPDATE`/`DELETE` |
| Viewers/Admins | `VIEWER_CREATE`/`DELETE`, `VIEWER_PERMISSIONS_UPDATE`, `VIEWER_PASSWORD_RESET`, `ADMIN_CREATE`/`UPDATE`/`DELETE`, `ADMIN_BLOCKED_SET`, `ADMIN_PASSWORD_RESET`, `PASSWORD_RESET_REQUESTED`/`COMPLETED` |
| API Keys | `API_KEY_CREATE`, `API_KEY_REVOKE`, `API_KEY_DELETE` |
| Mantenimiento | `MAINTENANCE_CREATE`/`UPDATE`/`END`/`DELETE` |
| Respaldos | `BACKUP_CREATE`, `BACKUP_REPLACE`, `BACKUP_DELETE`, `BACKUP_DOWNLOAD`, `BACKUP_IMPORT` (la purga de instancia queda deliberadamente sin auditar: borra todo el historial de auditoría, así que registrarla ahí sería contradictorio) |
| Sistema | `APP_SMTP_CHANNEL_SET`, `MONITORING_ENGINE_SETTINGS_SET` |

Para las ediciones (monitor, notificación, permisos de viewer, email de admin, ventana de
mantenimiento), `metadata.changes` guarda el diff exacto de qué campos cambiaron (`{ from, to }`
por campo), calculado con el helper puro `diffFields()` (`application/services/diff-fields.ts`) —
no solo "se editó". En notificaciones, los valores sensibles del `config`
(`webhookUrl`/`botToken`/`smtpPassword`) se enmascaran antes de guardarse en el diff (reutilizando
`maskSecret()`), para que un secreto rotado nunca quede en texto plano en el historial.

`ListAuditLogUseCase` resuelve el email del actor por `IUserRepository.findById` (cubre tanto
Admin como Viewer — un login de Viewer también se audita). Si `actorId` es `null` (un
`LOGIN_FAILED` con un identificador que no corresponde a ningún usuario existente — el único caso
donde `actorId` puede ser nulo en `IAuditLog`), se usa `metadata.attemptedIdentifier` en su lugar.

## 9. Notificaciones: plantillas, enmascarado de secretos y prueba SMTP

* **Plantillas por evento** (`DOWN`, `RECOVERED`, `LATENCY_HIGH`, `DEFACEMENT`) con variables
  `{{monitor}}`, `{{url}}`, `{{status}}`, etc., insertables con un clic desde un cheatsheet, más un
  selector de emojis — ambos widgets insertan en la posición del cursor del campo enfocado.
* **Enmascarado de secretos:** los campos `webhookUrl`/`botToken`/`smtpPassword` del `config` de un
  canal nunca viajan en texto plano en las respuestas de la API — se devuelven enmascarados
  (`••••` + últimos 4 caracteres). El formulario de edición reconoce ese formato: si el campo no fue
  modificado, el backend conserva el secreto real en vez de sobrescribirlo con el placeholder.
* **SMTP de aplicación** (usado solo para recuperación de contraseña, independiente del SMTP por
  canal de notificación) expone su estado (configurado/no, host, puerto — nunca la contraseña) y
  permite enviar un correo de prueba real desde `/settings`, sin esperar a que un usuario lo necesite.

## 10. Modo TV / Kiosko

Las cuentas Viewer con `isTvSessionEnabled` están pensadas para pantallas de sala de monitoreo sin
interacción humana frecuente: reciben un access token y refresh token de 1 año (evita
re-autenticaciones constantes) y el frontend activa una clase `body.kiosk-mode` con fuentes y
espaciados ampliados para lectura a distancia en TVs 4K, ocultando controles no esenciales (ej. la
barra de búsqueda) que no aplican a una pantalla de solo lectura.

## 11. Fallback automático para monitorear el mismo servidor (`host.docker.internal`)

Igual que el bypass de Cloudflare WAF (§2), este es otro caso donde un checker no toma un fallo de
red al pie de la letra sin antes descartar una causa conocida y benigna: un monitor cuyo target es
un servicio en el **mismo servidor físico** que Azkin (otro contenedor suelto, otro `docker
compose`, o un proceso nativo) puede fallar por IP LAN no alcanzable desde dentro del contenedor
`azkin-back` — un límite de red de Docker/el firewall del host, no una caída real del servicio.

* **Detección:** los checkers `HttpChecker`, `PortChecker` y `PingChecker`
  (`infrastructure/checkers/same-host-fallback.ts`, función `shouldAttemptHostGatewayFallback`)
  activan el fallback si el fallo es de **conexión** (`ECONNREFUSED`/`ETIMEDOUT`/`ENETUNREACH`/
  `EHOSTUNREACH` — para HTTP, extraído de `error.cause.code`) *y* además se cumple una de dos
  condiciones: el target es una **IP privada** (RFC 1918: `10.0.0.0/8`, `172.16.0.0/12`,
  `192.168.0.0/16`, más loopback), detectado automáticamente; o el monitor tiene marcado
  `sameHostAsAzkin: true`, declarado explícitamente por quien lo configuró (checkbox "Este
  objetivo vive en el mismo servidor que Azkin" en el formulario, solo visible para tipo
  http/ping/port) — cubre un dominio/hostname que resuelve al propio servidor, caso que
  `isPrivateIpv4` no puede inferir por sí sola. Nunca se activa ante un dominio público sin ese
  flag, ni ante una respuesta HTTP real (un 4xx/5xx genuino del servidor jamás dispara el
  fallback).
* **Fallback:** reintenta una sola vez, con timeout corto (5s), contra el mismo puerto/ruta pero
  usando `host.docker.internal` — hostname que Docker resuelve a la IP del host físico gracias a
  `extra_hosts: host.docker.internal:host-gateway` en `compose.yaml`/`compose.dev.yaml` (Docker
  Engine ≥ 20.10). Quien configura el monitor no necesita saber nada de esto: sigue usando la
  IP/dominio real del servicio.
* **Transparencia:** si el fallback fue necesario, el mensaje de estado del monitor lo dice
  explícitamente (ej. `200 OK (vía host.docker.internal: ... no alcanzable directamente desde el
  contenedor)`), para que sea auditable por qué un monitor está "arriba" sin depender del target
  configurado tal cual.

Ver [`docs/instalacion-docker.md`](./instalacion-docker.md) §10 para el detalle operativo y qué
hacer si el fallback tampoco alcanza el servicio (firewall del host más restrictivo).

## 12. Módulo de Mantenimiento (silenciado de alertas)

Nueva entidad `IMaintenanceWindow` (`domain/entities/maintenance-window.ts`) + puerto
`IMaintenanceRepository` + `SqliteMaintenanceRepository`, siguiendo el mismo patrón Clean
Architecture que notificaciones/respaldos. El alcance (`IMaintenanceScope`) reutiliza el mismo
shape `{ type: "all"|"group"|"monitor", value? }` que ya usan los permisos de Viewer
(`maintenance-scope-policy.ts` es el equivalente de `monitor-access-policy.ts`).

* **Silenciado real**, en `ExecuteCheckUseCase`: antes de ejecutar el checker, resuelve si hay una
  ventana activa para el monitor; si la hay, **no ejecuta el checker real**, guarda un heartbeat
  con `status: MonitorStatus.MAINTENANCE` (valor del enum que existía desde antes sin ningún
  productor) y no llama al notificador — el silenciado es implícito porque MAINTENANCE nunca entra
  al bloque de transición UP/DOWN que dispara alertas. `lastStatus`/`retryAttempts` se preservan
  intactos para que la siguiente transición real (al terminar el mantenimiento) se compare contra
  el último UP/DOWN confirmado, no contra MAINTENANCE.
* **Uptime 24h:** los heartbeats en MAINTENANCE quedan excluidos del `$match` de la agregación de
  `getSummaries()` — no cuentan ni en el numerador ni en el denominador (a diferencia de DEGRADADO,
  ver §13, que sí suma como crédito parcial).
* **Prioridad de grupo** (`combineStatus`): `DOWN > DEGRADED > PENDING > MAINTENANCE > UP`.
* **"¿Está vigente ahora mismo?"** se resuelve al vuelo, sin cron/timer nuevo: `closedAt === null
  && (mode === "immediate" || (startAt <= now && now <= endAt))`.
* **API** bajo `requireRole("admin")`: `POST/GET/PUT /api/v1/maintenance`,
  `POST /api/v1/maintenance/:id/end`, `DELETE /api/v1/maintenance/:id`.
* **UI:** `MaintenancePanelComponent` en `/settings` → pestaña **Mantenimiento**, mismo selector de
  alcance granular que ya usa el formulario de permisos de Viewer, y badge color **sky/azul**
  distinto de UP/DOWN/PENDING/DEGRADADO en todo el dashboard.

## 13. Estado DEGRADADO y monitoreo adaptativo

Complementa el silenciado de §12: un sitio que no está muerto, sino "pegado" (responde pero tarda,
o el host sigue vivo a nivel de red mientras la app dejó de responder) se distingue de una caída
total en vez de marcarse DOWN puro. Exclusivo a monitores `type: "http"`, con dos caminos de
entrada independientes en `ExecuteCheckUseCase`:

1. **Latencia alta directa:** un HTTP que responde OK pero por sobre `AZKIN_DEGRADED_LATENCY_MS`
   (default `5000`) pasa a `MonitorStatus.DEGRADED` de inmediato, sin esperar timeout ni pasar por
   reintentos. El `msg` del heartbeat indica la latencia real y el umbral, no el `"200 OK"`
   genérico del checker.
2. **Heurística post-caída** (fire-and-forget, no bloquea el aviso DOWN): tras confirmar DOWN,
   `runDegradationHeuristic()` prueba ping/TCP contra el mismo host, reutilizando
   `PingChecker`/`PortChecker` ya registrados en `composition-root.ts` (sin nueva inyección de
   dependencias, respetando sus timeouts y el `pLimit` global). Si cualquiera responde, guarda un
   segundo heartbeat DEGRADED con el ping real medido en esa capa (nunca el `ping: null` del
   heartbeat DOWN original) y notifica un segundo aviso. Si ambos fallan, el DOWN ya emitido queda
   como veredicto final.

**Polling adaptativo:** mientras un monitor está DOWN o DEGRADADO (por cualquiera de los dos
caminos), su intervalo de chequeo baja a `AZKIN_ACCELERATED_INTERVAL_SECONDS` (default `15`) —
nunca más rápido que el `retryInterval` propio del monitor
(`Math.max(acceleratedIntervalSeconds, monitor.retryInterval)`, para no violar un límite de
reintento explícitamente configurado más lento). Vuelve al intervalo normal apenas responde UP. Las
alertas siguen gateadas por transición real (`lastStatus !== status`), nunca por cada chequeo — un
monitor que permanece DOWN/DEGRADADO en chequeos consecutivos no repite el aviso pese al polling
más frecuente.

**Uptime 24h:** un heartbeat DEGRADADO suma **crédito parcial (0.5)** en `getSummaries()` — a
diferencia de MAINTENANCE (§12), que se excluye del todo. Badge color **naranja** en todo el
frontend (dashboard, quick-stats, heatmap).

**Configuración editable desde la UI:** ambos umbrales no viven solo en `.env` — nueva entidad
singleton `MonitoringEngineSettings` (mismo patrón que `AppSmtpSettings`) con
`ResolveMonitoringEngineConfig` (caché en memoria de 30s para no leer la base en cada chequeo)
resolviendo un override guardado en la base por encima del valor de `.env`. UI en `/settings` →
**Sistema** → "Motor de Monitoreo", con botón "Restablecer" por campo que vuelve al valor de
`.env` sin reiniciar el contenedor.

## 14. Federación de instancias (multi-región)

> 🚧 **Casi completo.** Enrollment por secreto compartido (sin mTLS ni puerto dedicado),
> sondeo periódico, vínculos de monitoreo y la vista "Por región/Combinado" del dashboard ya
> existen en el código (`application/use-cases/federation/*`,
> `infrastructure/http/routes/federation.routes.ts` y `federation-peer.routes.ts`) y fueron
> verificados end-to-end con dos instancias reales. Solo falta la extensión opcional de Informes
> Periódicos para incluir desglose federado — ver el detalle en
> [`ISSUES.md`](../ISSUES.md), **AZ-049**.

**Por qué existe esta decisión:** Azkin corre hoy como una única instancia con una única ubicación
geográfica de origen para sus checks activos. Eso impide distinguir "el sitio está realmente
caído" de "hay un problema de red regional entre el datacenter de Azkin y el sitio monitoreado"
(ej. un corte de peering entre Chile y Asia que no afecta al resto del mundo). La solución elegida
—correr una instancia Azkin completa por región y **federarlas**— se evaluó contra dos alternativas
descartadas explícitamente:

* **"Central único + nodos sonda livianos"**: un solo Azkin con la base de datos y el dashboard,
  y nodos remotos sin estado propio que solo ejecutan checks y reportan. Se descartó porque si el
  central cae, todo el sistema (dashboard, alertas, historial) cae con él — justo lo que se quería
  evitar.
* **"Malla P2P sin autoridad única"** (descubrimiento tipo gossip, consenso/quorum, datos
  replicados sin dueño): resuelve mejor la independencia, pero implica un rediseño distribuido
  completo, comparable a construir un sistema nuevo desde cero — sobredimensionado para el caso de
  uso real (comparar el mismo sitio desde un puñado de regiones).

**Modelo elegido — federación de instancias completas e independientes:** cada región corre un
Azkin normal y autosuficiente (su propia base de datos, dashboard, monitores y alertas). Dos
instancias se **enrolan** entre sí con un token de enrollment de un solo uso (mismo concepto que
el enrollment token de Elasticsearch/Kibana) y a partir de ahí intercambian resultados de
monitores vinculados explícitamente por el Admin como "el mismo objetivo". Si una instancia cae,
las demás no pierden ninguna funcionalidad propia; solo dejan de recibir datos frescos de esa
instancia para la vista combinada.

**Vínculos por pares, no un "grupo" con id sincronizado:** el vínculo entre un monitor local y su
equivalente remoto (`domain/entities/federated-monitor-link.ts`, `FederatedMonitorLink`) se ancla
en el monitor LOCAL — un monitor puede tener N vínculos, uno por cada peer con el que se comparó.
Esto logra combinar 3+ regiones sin necesitar sincronizar un identificador de grupo entre
instancias que no comparten autoridad. La confianza entre dos instancias ya federadas es "todo o
nada" (cualquiera puede listar los monitores del otro o pedir heartbeats de cualquiera por id, sin
ACL granular adicional) — mismo criterio que el modelo multi-admin sin aislamiento por tenant que
ya usa el resto de Azkin. La sola posesión del token de enrollment de un solo uso (válido por 20 min)
autoriza la conexión de inmediato ("todo o nada", sin paso de aprobación manual adicional), eliminando
fricción operativa y colas de espera; cualquier federación no deseada puede revocarse de inmediato con el botón "Revocar".

**Enrollment implementado — sin CA, sin mTLS, por secreto compartido cifrado en reposo:** al
diseñar la implementación se descartó una CA propia (innecesaria para un máximo de 5 pares) y,
tras una primera versión basada en mTLS con certificados autofirmados, también se descartó el
listener dedicado que ese modelo exigía — en el uso real, ese puerto separado resultó ser
exactamente el tipo de fricción operativa que la federación busca evitar (un puerto más que abrir
y sincronizar por máquina, con configuraciones de red distintas en cada una). El modelo actual es
más simple: durante el enrollment, quien se une (`JoinFederationUseCase`) genera un **secreto
aleatorio de 32 bytes por par** y lo manda en el mismo pedido de bootstrap que ya estaba protegido
solo por el token de un solo uso (mismo nivel de confianza que el intercambio de certificados que
reemplaza). Cada lado guarda ese mismo secreto **cifrado en reposo** (no solo un hash como las API
Keys: al ser el sondeo bidireccional, cada lado necesita poder recuperarlo en texto plano para
presentarlo cuando es él quien inicia el sondeo hacia el otro) con el mismo cifrado simétrico
AES-256-GCM ya usado en el proyecto (`infrastructure/security/tls-key-cipher.ts`,
`AZKIN_TLS_ENCRYPTION_KEY` — hoy su único consumidor, desde que se eliminó el listener HTTPS
nativo que originalmente compartía esta clave, ver §8.1 de `spec/02-arquitectura.md`).

**La clave de cifrado se deriva sola, sin configuración manual por nodo:** `AZKIN_TLS_ENCRYPTION_KEY`
no necesita fijarse a mano — si no está configurada, `resolve-tls-encryption-key.ts` deriva una
clave de 32 bytes vía HKDF-SHA256 a partir de `AZKIN_JWT_SECRET` (obligatorio y único por
instancia). Esto era un requisito operativo real para la federación multi-nodo: sin la derivación,
habría que generar y pegar a mano un secreto adicional en el `.env` de **cada** instancia antes de
poder enrolarla, justo lo que la federación busca evitar. Cada nodo deriva su propia clave
localmente — no se comparte ni se sincroniza entre pares — y quien prefiera un secreto
independiente del JWT puede seguir fijando `AZKIN_TLS_ENCRYPTION_KEY` explícitamente (ese valor
manual siempre gana sobre la derivación).

```mermaid
sequenceDiagram
    participant A as Instancia A (ej. Chile)
    participant B as Instancia B (ej. China)

    A->>A: Admin genera token (POST /federation/tokens) — un solo uso, expira en 20 min
    Note over A: El token se empaqueta junto a la URL de A en un código base64url
    A-->>B: Admin de B pega ese código en /federation/instances
    B->>B: Genera un secreto aleatorio de 32 bytes para este par
    B->>A: POST /federation/enrollments { token, secreto, label, url }
    A->>A: Consume el token atómicamente (AcceptEnrollmentUseCase), valida cuota (máx. 5)
    A->>A: Persiste FederatedInstance con el secreto cifrado en reposo
    B->>B: Persiste FederatedInstance con el mismo secreto cifrado en reposo
    Note over A,B: Desde aquí, la confianza es el secreto compartido, no un canal seguido abierto
```

```mermaid
sequenceDiagram
    participant A as Instancia A
    participant B as Instancia B

    Note over A,B: Tick del cron cada 2 min (RunFederationSyncUseCase), sobre el mismo puerto que la API principal
    A->>B: GET /federation/peer/sync?monitorId=<remoteMonitorId>&since=<último_timestamp_utc_recibido><br/>header X-Federation-Secret: <secreto descifrado>
    Note over B: verify-peer-secret.ts descifra y compara el secreto de cada instancia activa (máx. 5)<br/>en CADA request — revocar corta el acceso de inmediato
    B-->>A: Heartbeats del monitor vinculado, generados desde ese cursor (UTC, en lote)
    A->>A: Persiste en federated_heartbeats (30 días) y actualiza lastSyncedAt
    Note over A: Si B no responde por más del umbral (3x el intervalo del tick),<br/>A marca notifiedDown y envía un correo (mismo mecanismo que los Informes)
```

**Mismo puerto que la API principal:** el sondeo y la exploración de monitores del par
(`GET /federation/peer/monitors`) corren sobre el mismo `app`/puerto Express que el resto de la
API (`/api/v1/federation/peer/*`) — no hay listener ni puerto dedicado. El cliente saliente
(`infrastructure/security/federation-fetch-client.ts`) es un `fetch()` liso con el header
`X-Federation-Secret`, sin agente ni certificado especial; funciona igual si el destino sirve HTTP
plano o HTTPS terminado en nginx delante del backend (ver `docs/instalacion-docker.md` §6) —
`SetFederationOwnUrlUseCase` avisa en el log si la dirección propia configurada usa `http://` fuera
de un entorno de desarrollo, ya que en ese caso el secreto compartido viaja sin cifrar.
**Límite conocido:** cambiar la dirección pública propia (`/settings` → Multi-Región) no reanuncia
el cambio a los pares ya enrolados — cada uno guardó el `remoteUrl` de esta instancia al enrolarse,
y seguirá usando ese valor viejo hasta que se vuelva a enrolar (no existe protocolo de re-anuncio;
fuera de alcance por el mismo criterio de "herramienta simple" del resto de esta sección).

**Límites deliberados de esta decisión (no técnicos, de alcance):**

* **Máximo 5 instancias federadas simultáneas.** El modelo de malla completa (cada par se enrola
  directamente) es simple y suficiente para ese tamaño; no se diseña para 10+ instancias, relay/hub
  ni invitación en bloque — eso sería sobreingeniería para el caso de uso real.
* **Alertas siempre independientes por instancia**: cada Azkin notifica según lo que ve
  localmente, sin esperar confirmación de sus pares.
* **La vista "Combinado" nunca reemplaza la vista por-región**, y reutiliza la misma jerarquía de
  severidad que ya usa `combineStatus()` en `get-group-overview.usecase.ts` — extraída a
  `application/services/combine-monitor-status.ts` para que ambos casos de uso compartan una
  única regla (`DOWN > DEGRADED > PENDING > MAINTENANCE > UP`) en vez de mantener dos.

---

## 15. Alertas de CVE

Inventario pasivo del software de cada monitor y alertas cuando aparece un CVE crítico que lo
afecta. Viene apagado (`vulnerability_settings.enabled = 0`) y todo es solo para Admins: los
Viewers no ven inventario ni hallazgos, tampoco de sus monitores permitidos.

```mermaid
graph LR
    Tick[Tick de cada minuto] --> FP[RunFingerprintsUseCase]
    Tick --> VC[RunVulnCheckUseCase]
    FP -->|HTTP / SNMP| Det[Detectores + fingerprint-rules.json]
    Det --> CPE[CPE: catálogo + diccionario NVD]
    CPE --> Inv[(monitor_components)]
    VC --> NVD[NVD CVE API]
    VC --> EUVD[ENISA EUVD]
    VC --> KEV[Catálogo KEV de CISA]
    VC --> Match[cve-match: rangos de versión + umbral]
    Inv --> Match
    Match --> Find[(cve_findings)]
    Find --> CTI[OpenCTI enrichment]
    CTI --> Alert[Correo + evento CVE_CRITICAL en canales]
```

| Pieza | Dónde | Qué hace |
|---|---|---|
| Detección | `infrastructure/vulnerability/http-fingerprinter.ts`, `snmp-fingerprinter.ts`, `fingerprint-engine.ts` | 1 GET de la página (1 MB) y hasta 20 recursos (`Range: bytes=0-4095`), mismo host primero y después CDN conocidos; `sysDescr` por SNMP v1/v2c. Usa el `userAgent`, `ignoreTls` y la política de salida del monitor |
| Programación | `run-fingerprints.usecase.ts`, `fingerprint-schedule.ts` | Cada monitor con un desfase por hash dentro del intervalo (24 h por defecto); reclamo atómico de hasta 10 por tick, de a 3 en paralelo |
| Conciliación | `reconcile-components.ts` | Estados `auto`, `suggested`, `confirmed`, `ignored`, `gone`; historial de versiones (20), `versionDrift` en confirmados, `gone` tras 3 corridas sin verlo |
| Revisión | `run-vuln-check.usecase.ts`, `nvd-cve-source.ts`, `euvd-cve-source.ts` | Ventana global cada N horas (2 por defecto) con 15 min de solape y tramos de 7 días; carga inicial por producto la primera vez que se ve un CPE (`cve_checked_cpe`) |
| Cruce | `application/services/cve-match.ts` | Los cuatro operadores de rango de NVD sobre `cpeMatch` con `vulnerable = true`; umbral (9.0 por defecto) sobre la puntuación más alta entre CVSS 4.0, 3.1 y 3.0 |
| Avisos | `cve-alert-sender.ts`, `multichannel-notifier.ts` | Correo siempre y evento `CVE_CRITICAL` en los canales del monitor; una alerta por CVE con todos sus monitores, resumen por producto en la carga inicial y escalamiento si entra en KEV o cruza el umbral |

**Fuentes.** NVD es la principal (API key opcional, solo desde Ajustes → Seguridad (CVE); no hay variable de
entorno). ENISA EUVD es opcional: en modo `fallback` solo corre si NVD falla y arranca desde
donde quedó NVD; en modo `both` corre siempre, pero sobre un hallazgo que ya vino de NVD solo suma
su código `EUVD-…`, KEV y EPSS, sin reemplazar la puntuación ni repetir el aviso. Una búsqueda de
EUVD que supera el tope de páginas nunca se corta: la ventana se pide día por día y un producto se
acota por fabricante; si igual no alcanza, falla (`CveQueryTooBroadError`) y no avanza el cursor.
OpenCTI se usa en modo `enrichment` (el modo `primary` espera la decisión de spec 11 §11).

**Omitir análisis CVE.** `monitors.skip_cve_analysis` saca al monitor de la detección y del cruce.
El cambio se aplica igual desde la edición, la edición masiva, la importación de activos y los
respaldos (`application/services/monitor-vuln-cleanup.ts`): al activarlo se borra su programación y
sus hallazgos abiertos pasan a `resolved`; al quitarlo se borra `cve_checked_cpe` de sus
componentes y la próxima revisión repite la carga inicial, que reabre lo que siga aplicando. Los
resúmenes y listados no cuentan monitores omitidos.

**Persistencia.** Migraciones `002-vulnerabilities.sql` (componentes, programación, hallazgos,
configuración singleton y caché de CPE, con FK en cascada al monitor), `003-euvd-source.sql`,
`004-monitor-skip-cve.sql`, `005-finding-euvd-id.sql` y `006-below-threshold-findings.sql`. Los CVE de severidad
baja en adelante se guardan como hallazgos aunque estén bajo el umbral (sin avisos). Cuando la
detección ve software nuevo o con otra versión, `RunVulnCheckUseCase.recheckInventory()` lo cruza al
momento (solo carga inicial, sin ventanas) y resuelve lo que ya no aplica. La API key de NVD y el token de OpenCTI se
guardan sellados y entran en la rotación de clave; los respaldos llevan la configuración y los
componentes confirmados o ignorados.

**API** (`/api/v1/vulnerabilities`, solo Admin con sesión): `settings`, `settings/test-opencti`,
`sync`, `detect-all`, `summary`, `inventory`, `findings` (+ `PATCH findings/:id`) y `cpe-search`;
por monitor, `/api/v1/monitors/:id/components` (listar, alta manual, `detect`, editar, borrar).

**Frontend.** Panel `/security` (Resumen, Hallazgos, Inventario, Por sitio; acepta
`?tab=…&monitorId=…`), ajustes en `/settings?tab=security`, contador en la barra de navegación,
tarjeta en el resumen del Dashboard y cajón «Vulnerabilidades y CVEs» en el detalle de cada monitor
HTTP/SNMP. `core/utils/cvss.util.ts` reúne el color por severidad y los enlaces a NVD/EUVD.
