# Versionado y publicación

Cada push a `main` o `develop` pasa por la CI (`.github/workflows/ci.yml`): lint, typecheck, tests
del backend y del frontend, la prueba de la migración desde MongoDB contra un `mongo:8` real, build, `pnpm audit` y un análisis de las imágenes con
Trivy. Si todo pasa y hay cambios fuera de documentación (`README*.md`, `docs/`, `assets/` de portada, `CHANGELOG.md`, `ISSUES.md`, `.github/FUNDING.yml`), `release.yml` versiona y publica; si un push o PR solo modifica documentación o imágenes del README, solo corre el job rápido `tooling` y se omiten automáticamente los builds pesados, Trivy y el `release` (sin generar tag ni nueva imagen en GHCR). Los pull requests nunca corren `release`.

## Ramas y versiones

| Rama | Versión | Imágenes en GHCR | Además |
|---|---|---|---|
| `main` | `X.Y.Z` | `X.Y.Z`, `X.Y`, `X`, `latest`, `sha-<commit>` | Commit `chore(release): vX.Y.Z` con el CHANGELOG y los `package.json` actualizados, tag `vX.Y.Z`, GitHub Release con las notas, y merge de ese commit a `develop` |
| `develop` | `X.Y.Z-dev.N` | `X.Y.Z-dev.N`, `develop`, `sha-<commit>` | Pre-release `vX.Y.Z-dev.N` en GitHub con lo pendiente del CHANGELOG (`[Unreleased]`); nunca queda como «Latest» ni cuenta para calcular la versión estable |

`X.Y.Z` es la próxima versión estable y `N` el número de corrida de la CI, así que las versiones de
prueba siempre crecen.

## Cómo se calcula la versión

`scripts/release/version.mjs` lee los mensajes de commit desde el último tag `vX.Y.Z` (sin tags, la
base es la última versión del CHANGELOG):

| En algún commit | Salto | Ejemplo |
|---|---|---|
| `tipo!:` o `BREAKING CHANGE:` en el cuerpo | mayor | `1.6.0` → `2.0.0` |
| `feat:` / `feat(ámbito):` | menor | `1.6.0` → `1.7.0` |
| Cualquier otro (`fix`, `chore`, `docs`…) | parche | `1.6.0` → `1.6.1` |

Las notas del release salen de la sección `[Unreleased]` del CHANGELOG, que el workflow renombra a
`[X.Y.Z] - fecha`. Por eso cada cambio se anota en `[Unreleased]` en el mismo commit que lo
introduce.

Para ver qué versión saldría sin publicar nada:

```bash
node scripts/release/version.mjs next --channel stable
```

### Versión 2.0 (MongoDB → SQLite)

2.0.0 cambia la base de datos y exige migrar los datos al actualizar, así que al menos un commit
de la serie debe llevar `BREAKING CHANGE:` en el cuerpo (o `feat!:`). Sin eso, la serie saldría
como 1.7.0.

- La herramienta de migración y `compose.migrate.yaml` viven solo en 2.0.x; se retiran en 2.1.0.
  Por eso, **desde 1.x se actualiza siempre pasando por 2.0.x**: primero 2.0.x con la migración y
  después la versión que corresponda. Una 1.x que salte directo a 2.1 o posterior no tiene con qué
  migrar (el backend se niega a arrancar sin la base SQLite).
- Las notas de 2.0.0 deben incluir los pasos de actualización (`docs/instalacion-docker.md` §7b).
- La versión 1.6.0 (MongoDB) se conserva en la rama `release/1.x` (y en el tag `v1.6.0`), creada desde
  `main` antes de que 2.0 llegue a `main`. La CI no publica desde esa rama: un arreglo urgente
  sobre 1.x se construye localmente o se publica a mano.

## Configuración única en GitHub

1. **Paquetes públicos.** La primera publicación crea `azkin-backend` y `azkin-frontend` en GHCR
   como privados. En *Packages → (paquete) → Package settings → Change visibility*, márcalos
   públicos para que cualquiera pueda hacer `docker compose pull` sin iniciar sesión.
2. **Rama `main` protegida.** El workflow sube a `main` el commit de la versión. Si la rama exige
   pull requests, crea un token *fine-grained* con permiso *Contents: read and write* sobre el
   repositorio, guárdalo como secreto `RELEASE_TOKEN` y agrégalo a la lista de quienes pueden
   saltarse la protección. Sin protección no hace falta: alcanza con el token del workflow.
3. **Permisos del workflow.** En *Settings → Actions → General → Workflow permissions*, deja
   «Read and write permissions» (o confía en los `permissions:` que declara cada job).

## Si algo falla

- **Falló la publicación de imágenes después de crear el tag.** Vuelve a ejecutar la corrida desde
  Actions: el workflow detecta que el commit ya tiene tag y reutiliza esa versión en vez de
  calcular otra.
- **No se pudo llevar la versión a `develop`.** Queda un aviso en la corrida. Resuélvelo a mano:
  `git checkout develop && git merge main`.
