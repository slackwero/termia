# Vista GitLab: plan de implementación

> **Para agentes:** SUB-SKILL REQUERIDA: usar superpowers:subagent-driven-development (recomendado) o superpowers:executing-plans para implementar este plan tarea por tarea. Los pasos usan casillas (`- [ ]`) para el seguimiento.

**Objetivo:** reemplazar la vista "Merge requests" (atada al repo de la consola) por una vista global **GitLab**, con un botón Conectar que guarda un token personal en el Llavero y la lista de MRs abiertos del usuario.

**Arquitectura:** un módulo nuevo `src/main/gitlab/` (API, Llavero y `GitlabService`) reemplaza a `src/main/forge/`. El token entra una vez por IPC, se prueba, se guarda con `security -i` por la entrada estándar y desde ahí solo lo lee el proceso principal. La interfaz es `GitlabView.tsx`.

**Stack:** Electron, TypeScript, React 19, Vitest y Playwright. Sin dependencias nuevas.

**Spec:** `docs/superpowers/specs/2026-11-22-vista-gitlab-design.md`.

## Restricciones globales

- Interfaz, comentarios y commits en español, con ortografía completa.
- Repo público: nada de nombres de empresas, grupos reales de GitLab, usuarios reales ni tokens (los de prueba son inventados y obvios: `glpat-prueba…`).
- Programas externos solo por `runCommand`, con tiempo límite. El token **nunca** va en los argumentos de un proceso.
- Las pruebas nunca tocan gitlab.com ni el Llavero real: `TERMIA_GITLAB_API`, `TERMIA_SECURITY_BIN` y llaveros temporales (`tests/support/keychain.ts`).
- Mensajes de error fijos: nunca el cuerpo de una respuesta de GitLab.
- Sin push. Cada commit termina con `Claude-Session: https://claude.ai/code/session_01Lq6JSGJeaQQwMXDVnXYPSz`.
- Al cerrar cada tarea: `npm run typecheck` y `npm test` en verde.

## Foco de la revisión

1. **`security -i` que falla sin código de salida distinto de 0:** el guardado se confirma leyendo el ítem de vuelta; si no coincide, "No se pudo guardar el token en el Llavero" (Tarea 1).
2. **Un token con comillas, espacios o saltos de línea pegado en el campo:** se rechaza por formato antes de tocar `security` (Tarea 1).
3. **GitLab que responde 401 con el token guardado** (vencido o revocado): estado `rejected`, la vista ofrece Conectar otra vez y no queda en "cargando" (Tareas 1 y 2).
4. **Sin red o GitLab lento:** mensaje fijo, el usuario sigue viendo su nombre y el botón Actualizar (Tarea 1).
5. **Un `web_url` que no es https de gitlab.com:** esa fila no tiene enlace (Tarea 1).

---

## Contratos (`src/shared/gitlab.ts`, Tarea 1)

```ts
export interface GitlabMr {
  title: string
  reference: string        // 'grupo/proyecto!15'
  url: string | null       // solo https de gitlab.com
  updatedAt: string | null // ISO
  draft: boolean
  conflicts: boolean
}
export type GitlabOverview =
  | { status: 'disconnected' }
  | { status: 'rejected' }                       // el token guardado ya no sirve
  | { status: 'ok'; user: string; mrs: GitlabMr[] }
  | { status: 'error'; user: string | null; message: string }
export type GitlabConnectResult = { ok: true; overview: GitlabOverview } | { ok: false; message: string }
```

API del preload (`window.termia.gitlab`): `overview(opts?: { fresh?: boolean }): Promise<GitlabOverview>`, `connect(token: string): Promise<GitlabConnectResult>`, `disconnect(): Promise<GitlabOverview>`. Constante compartida `GITLAB_TOKEN_PAGE = 'https://gitlab.com/-/user_settings/personal_access_tokens?name=TermIA&scopes=read_api'`.

---

### Task 1: proceso principal

**Archivos:**
- Crear: `src/shared/gitlab.ts`, `src/main/gitlab/api.ts`, `src/main/gitlab/keychain.ts`, `src/main/gitlab/GitlabService.ts`
- Mover: `src/main/forge/common.ts` → `src/main/gitlab/common.ts` (con `git mv`; se quitan `PipelineState` y su reexport)
- Borrar: `src/main/forge/` (resto), `src/shared/forge.ts`, `tests/unit/{ForgeService,github,gitlab,remote}.test.ts`, `tests/e2e/mrs.spec.ts`, `tests/e2e/fixtures/fake-gh.sh`
- Modificar: `src/main/validate.ts`, `src/main/ipc.ts`, `src/main/index.ts`, `src/preload/index.ts`, `src/shared/api.ts`, `src/main/testOverrides.ts` (quitar `ghBin`), `src/main/config/localConfig.ts` (quitar `gitlab.hosts`) y sus pruebas
- Pruebas: `tests/unit/gitlabApi.test.ts`, `tests/unit/GitlabService.test.ts`, `tests/integration/gitlabKeychain.test.ts`, más `validate.test.ts`, `testOverrides.test.ts` y `localConfig.test.ts`

**Interfaces:**
- `api.ts`: `class GitlabAuthError`, `class GitlabApiError` (mensaje fijo); `fetchUser(d: ApiDeps): Promise<string>` (el `username`); `fetchMyMergeRequests(d: ApiDeps): Promise<GitlabMr[]>` con `GET /merge_requests?scope=created_by_me&state=opened&order_by=updated_at&per_page=50`. `ApiDeps = { fetch: typeof fetch; apiBase: string; token: string }`. Encabezado `PRIVATE-TOKEN`, `redirect: 'error'`, 10 s. `reference` sale de `references.full`; `conflicts` de `has_conflicts === true`; `draft` de `draft === true`; `url` con `safeUrl(web_url, 'gitlab.com')`. Filas sin título o sin referencia se descartan.
- `keychain.ts`: `isTokenFormat(x: string): boolean` (`/^[A-Za-z0-9_.-]{20,255}$/`); `readToken(run, securityBin, secret, env?): Promise<string | null>`; `saveToken(run, securityBin, secret, token, keychain?: string): Promise<void>` — corre `security -i` con `input: 'add-generic-password -a GITLAB_TOKEN -s termia:<secret> -l "TermIA: <secret>" -U -w <token>[ <keychain>]\n'`, luego lee de vuelta y lanza `Error('No se pudo guardar el token en el Llavero')` si no coincide; `deleteToken(run, securityBin, secret, keychain?): Promise<void>` (`delete-generic-password -s termia:<secret>`; que no exista no es error). `readToken` y `deleteToken` también aceptan el llavero opcional al final de los argumentos (para la prueba de integración).
- `GitlabService` con deps `{ run, tools, loadConfig, overrides, fetch?, now? }`:
  - `overview({ fresh }?)`: sin token → `disconnected`; 401 → `rejected`; error de API → `error` con el usuario conocido (o `null`); bien → `ok`. Caché de 15 s salvo `fresh`; `rejected` y `disconnected` no se guardan en caché. El usuario se pide una vez y se recuerda hasta `disconnect` o `connect`.
  - `connect(token)`: formato inválido → `{ ok: false, message: 'Ese token no tiene el formato de GitLab' }`; `fetchUser` con ese token: 401 → `{ ok: false, message: 'GitLab rechazó el token' }`, otro error → su mensaje fijo; bien → `saveToken`, limpia caché y devuelve `{ ok: true, overview }` (ya con la lista).
  - `disconnect()`: `deleteToken`, olvida usuario y caché, devuelve `{ status: 'disconnected' }`.
  - `apiBase` = `overrides.gitlabApiBase ?? 'https://gitlab.com/api/v4'`; `securityBin` = `overrides.securityBin ?? '/usr/bin/security'`; `secret` = `config.gitlab.secret`.
- `validate.ts`: `asGitlabToken(x: unknown): string` — solo tipo y largo (≤ 4096); el formato lo juzga `connect` para dar un mensaje claro.
- IPC: `gitlab:overview` (con `asFreshOptions`), `gitlab:connect` (con `asGitlabToken`), `gitlab:disconnect`. Se quita `forge:overview`.

- [ ] **Paso 1: pruebas que fallan.**
  - `gitlabApi.test.ts` (con `fetch` falso): lista dos MRs (uno borrador y con conflictos) y descarta uno sin `references`; un `web_url` de otro host da `url: null`; 401 → `GitlabAuthError`; 500 → `GitlabApiError('GitLab respondió con el código 500')`; error de red → `'No se pudo conectar con GitLab'`; el pedido lleva `PRIVATE-TOKEN` y `redirect: 'error'` y la ruta exacta de la lista.
  - `GitlabService.test.ts` (con `run` y `fetch` falsos): sin token → `disconnected`; con token → `ok` con usuario y lista; 401 → `rejected`; `connect('mal formato!')` no llama a `fetch` ni a `security`; `connect` con 401 no guarda; `connect` válido llama a `security` con `['-i']` y el token **solo** en `input` (ningún argumento de ninguna llamada contiene el token); si la lectura de vuelta no coincide → `{ ok: false, message: 'No se pudo guardar el token en el Llavero' }`; `disconnect` llama a `delete-generic-password -s termia:gitlab` y devuelve `disconnected`; el caché de 15 s y `fresh`.
  - `tests/integration/gitlabKeychain.test.ts`: con `makeTempKeychain([])`, `saveToken` guarda `glpat-prueba-1234567890abcdef`, `readToken` lo devuelve, `saveToken` otro valor lo reemplaza (`-U`), `deleteToken` lo borra y `readToken` da `null`.
  - `validate.test.ts`: `asGitlabToken` rechaza no-texto y más de 4096 caracteres.
- [ ] **Paso 2:** `npx vitest run tests/unit/gitlabApi.test.ts tests/unit/GitlabService.test.ts` → FALLA.
- [ ] **Paso 3:** implementar, cablear IPC, preload, API e `index.ts`; borrar `forge` y sus pruebas; quitar `ghBin` y `gitlab.hosts`.
- [ ] **Paso 4:** `npm run typecheck` (la interfaz vieja de MRs se puede dejar sin compilar solo si la Tarea 2 la reemplaza en el mismo commit; si no, adaptar lo mínimo), `npm test` y `npm run test:integration` → verde.
- [ ] **Paso 5:** commit `feat: GitLab global en el proceso principal con token personal en el Llavero`.

### Task 2: la vista

**Archivos:**
- Crear: `src/renderer/src/components/gitlab/GitlabView.tsx`, `tests/e2e/gitlab.spec.ts`, `tests/e2e/fixtures/fake-security.sh`
- Borrar: `src/renderer/src/components/mrs/MergeRequestsView.tsx` y sus estilos `mr-*` que ya no se usen
- Modificar: `src/renderer/src/state/store.ts` (`SidebarView`: `'mrs'` → `'gitlab'`), `ActivityBar.tsx` (`id: 'gitlab'`, `label: 'GitLab'`, mismo ícono), `Sidebar.tsx`, `styles.css`, `README.md` (la sección "Merge requests y pipelines" pasa a "GitLab"; se quita `hosts` del ejemplo de `config.json`)

**Comportamiento y textos:**
- Título `GITLAB`; conectado: `GITLAB · @usuario`, botón `Actualizar`.
- `disconnected`: `Conecta TermIA con tu cuenta de gitlab.com para ver tus merge requests.` y `Conectar`.
- `rejected`: `GitLab rechazó el token guardado: puede haber vencido o haber sido revocado.` y `Conectar`.
- Conectar: `openExternal(GITLAB_TOKEN_PAGE)` y el formulario: párrafo `Crea un token con el permiso read_api en la página que se abrió y pégalo aquí.`, `input type="password"` con etiqueta `Pega el token` (`autoComplete="off"`), `Guardar` (deshabilitado si está vacío o guardando) y `Cancelar`. Al guardar o cancelar, el campo se vacía. Error de `connect` debajo del campo.
- `ok`: subtítulo `Mis merge requests abiertos (N)`; sin MRs: `No tienes merge requests abiertos.`; cada fila es un botón (si hay `url`) con el título, una línea tenue `reference · relativeTime(updatedAt)` y las marcas `Borrador` y `Con conflictos`. Clic → `openExternal(url)`.
- `error`: el mensaje y la lista anterior si la había.
- `Desconectar` al final, con `ConfirmDialog`: `¿Desconectar GitLab? Se borra el token de TermIA del Llavero.`
- Sondeo con `startPolling(load, 60_000)`; `Actualizar` pide `fresh: true`.

- [ ] **Paso 1: e2e que falla** `gitlab.spec.ts`. Un servidor HTTP en la prueba hace de API (`/api/v4/user` y `/api/v4/merge_requests`), acepta solo `PRIVATE-TOKEN: glpat-prueba-valido-1234567890` y registra si recibió alguna otra cosa. `fake-security.sh` guarda el valor en `$HOME/.llavero-falso` (lee el `-w` de la línea de `-i`; `find-generic-password … -w` lo imprime; `delete-generic-password` lo borra). `launchApp` con `TERMIA_GITLAB_API=http://127.0.0.1:<puerto>/api/v4` y `TERMIA_SECURITY_BIN`. `shell.openExternal` se reemplaza con `app.evaluate` para registrar las URL (como en `consoles.spec.ts`). Pasos:
  - la barra tiene el botón `GitLab`; la vista dice `Conecta TermIA…`;
  - `Conectar` registra la URL de la página de tokens con `name=TermIA&scopes=read_api`;
  - pegar `glpat-prueba-invalido-123456789` → `GitLab rechazó el token`; pegar el válido → `GITLAB · @prueba` y dos filas, una con `Borrador`;
  - clic en una fila registra su `web_url`;
  - `Desconectar` → confirmar → vuelve `Conecta TermIA…` y `.llavero-falso` ya no existe.
- [ ] **Paso 2:** `npm run build && npx playwright test tests/e2e/gitlab.spec.ts` → FALLA.
- [ ] **Paso 3:** implementar la vista, el cambio de id y los estilos; README.
- [ ] **Paso 4:** `npm run typecheck`, `npm test`, `npm run build && npx playwright test tests/e2e/gitlab.spec.ts` → verde.
- [ ] **Paso 5:** commit `feat: vista GitLab global con Conectar y tus merge requests abiertos`.

### Task 3: cierre

- [ ] `npm run typecheck`, `npm test`, `npm run test:integration`, `npm run test:e2e` en verde.
- [ ] Revisión final de la rama por un revisor nuevo; arreglar lo importante.
- [ ] Registro privado `docs/privado/2026-11-22-gitlab-registro.md` y estado en `CLAUDE.md`.
