# <p align="center"><img src="../assets/logo.png" alt="Azkin Logo" width="150"/></p>

# <p align="center">Azkin — Frontend</p>

SPA en Angular 22 (Standalone Components, Signals) para el panel de monitoreo de Azkin.
Consume la API REST y los WebSockets del [backend](../backend) y no tiene estado propio
persistente: toda la fuente de verdad vive en la base SQLite del backend, servida vía `core/services`.
Todos los componentes usan `ChangeDetectionStrategy.OnPush` (default de Angular 22; lo exige el lint).

Implementa la spec [`spec/06-ui-ux.md`](../spec/06-ui-ux.md).

## Estructura

```
src/app/
├── core/            Servicios inyectables (auth, monitores, notificaciones, tema, i18n,
│                     confirm/toast), guards de ruta, interceptores HTTP, utilidades puras
├── features/
│   ├── auth/         Login, registro (deshabilitado tras el primer Admin), recuperación de clave
│   ├── dashboard/     Vista principal: KPIs, árbol de monitores, gráficas ECharts, alta/edición,
│   │                     vista de un grupo (`group-dashboard`) y cajón de CVEs del monitor
│   ├── settings/       Panel Admin por pestañas: Alertas, Viewers, Respaldos, Mantenimiento, Informes,
│   │                     Multi-Región, Sistema, API Keys, Auditoría, Modos Temáticos, Seguridad (CVE), Debug
│   ├── security/       Panel `/security` (solo Admin): Resumen, Hallazgos, Inventario y Por sitio de las
│   │                     alertas de CVE; acepta `?tab=…&monitorId=…`
│   └── profile/        Gestión de la propia cuenta (cualquier rol autenticado)
└── shared/components/  Componentes de presentación reutilizables (modales, toasts, badges, etc.)
```

`dashboard.ts` y `settings.ts` son orquestadores delgados que delegan a subcomponentes por
dominio — ver [`docs/ARCHITECTURE.md`](../docs/ARCHITECTURE.md) §3 para el detalle de la
descomposición y qué queda intencionalmente fuera (gráficos ECharts + panel de detalle
del dashboard).

## Desarrollo

Requiere el [backend](../backend) corriendo en paralelo (las llamadas HTTP usan la ruta relativa
`/api/v1`, resuelta por el proxy de Nginx en producción o por el mismo origen en Docker; para
`ng serve` local sin Docker, sirve el frontend detrás de un proxy propio hacia `localhost:3000` o
ajusta `MonitorService`/`AuthService` para apuntar a la URL absoluta del backend).

```bash
pnpm install
pnpm start          # ng serve, http://localhost:4200
```

## Verificación

```bash
pnpm lint            # ESLint + angular-eslint (también las plantillas)
pnpm test            # Vitest (ng test --watch=false)
pnpm run build       # ng build, compila a dist/
```

La CI corre los tres en cada push. Los tests viven junto al código (`*.spec.ts`): sesión,
interceptor, guards, política de contraseñas, formulario de monitores, servicio de
vulnerabilidades y utilidades de `core/utils` (`cvss.util`, `monitor-status.util`, …).

## Docker

Ver [README raíz](../README.md#-inicio-rápido-docker): `docker compose -f compose.dev.yaml build --no-cache && docker compose -f compose.dev.yaml up`
(hot-reload) o `docker compose build --no-cache && docker compose up -d` (producción, build multi-stage servido por Nginx —
ver [`nginx/default.conf.template`](./nginx/default.conf.template) para el proxy de `/api/` y `/socket.io/` hacia el backend).
