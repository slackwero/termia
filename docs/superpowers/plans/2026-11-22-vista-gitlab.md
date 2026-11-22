# Vista GitLab: plan de implementación

> **Para agentes:** SUB-SKILL REQUERIDA: usar superpowers:subagent-driven-development (recomendado) o superpowers:executing-plans para implementar este plan tarea por tarea. Los pasos usan casillas (`- [ ]`) para el seguimiento.

**Objetivo:** reemplazar la vista "Merge requests" (atada al repo de la consola) por una vista global **GitLab**: Conectar con OAuth (PKCE, retorno a `127.0.0.1:7181`) y la lista de MRs abiertos del usuario.

**Arquitectura:** un módulo `src/main/gitlab/` (API, Llavero, OAuth y `GitlabService`) reemplaza a `src/main/forge/`. El token de acceso vive en memoria; el refresh token, en el Llavero, guardado con `security -i` por la entrada estándar. La interfaz es `GitlabView.tsx`.

**Stack:** Electron, TypeScript, React 19, Vitest y Playwright. Sin dependencias nuevas (`node:crypto`, `node:http`).

**Spec:** `docs/superpowers/specs/2026-11-22-vista-gitlab-design.md`.

## Restricciones globales

- Interfaz, comentarios y commits en español, con ortografía completa.
- Repo público: nada de nombres de empresas, grupos reales, usuarios reales, el Application ID real ni tokens. Los de prueba son inventados y obvios.
- Programas externos solo por `runCommand`, con tiempo límite. Ningún token va en los argumentos de un proceso.
- Las pruebas nunca tocan gitlab.com ni el Llavero real: `TERMIA_GITLAB_BASE`, `TERMIA_GITLAB_CALLBACK_PORT`, `TERMIA_SECURITY_BIN` y llaveros temporales (`tests/support/keychain.ts`).
- Mensajes de error fijos: nunca el cuerpo de una respuesta de GitLab.
- Sin push. Cada commit termina con `Claude-Session: https://claude.ai/code/session_01Lq6JSGJeaQQwMXDVnXYPSz`.
- Al cerrar cada tarea: `npm run typecheck` y `npm test` en verde.

## Foco de la revisión

1. **Dos Conectar seguidos** (doble clic, o Conectar mientras otro espera): uno solo escucha en el puerto; el segundo cancela al primero o se rechaza, sin dejar el puerto tomado (Tarea 2).
2. **El puerto 7181 ocupado:** mensaje "El puerto 7181 está ocupado: cierra lo que lo usa y vuelve a intentar", sin quedar en "esperando" (Tarea 1).
3. **Renovación que trae un refresh token nuevo pero no se puede guardar:** la vista no queda conectada con un refresh token que ya no existe en el Llavero; pasa a error y, en el próximo intento sin token, a "rechazada" (Tarea 2).
4. **Una petición al `/callback` sin `state`, con otro `state` o con otra ruta:** se responde 400/404 y se sigue esperando la buena hasta el plazo (Tarea 1).
5. **GitLab responde 401 con un token de acceso que aún no vence:** se renueva una vez y se reintenta; si vuelve a fallar, "rechazada" (Tarea 2).

---

## Contratos (`src/shared/gitlab.ts`)

```ts
export interface GitlabMr { title: string; reference: string; url: string | null; updatedAt: string | null; draft: boolean; conflicts: boolean }
export type GitlabOverview =
  | { status: 'disconnected'; canConnect: boolean }  // canConnect: config.json tiene gitlab.aplicacion
  | { status: 'rejected' }
  | { status: 'ok'; user: string; via: 'oauth' | 'pat'; mrs: GitlabMr[] }
  | { status: 'error'; user: string | null; message: string }
export type GitlabConnectResult = { ok: true; overview: GitlabOverview } | { ok: false; message: string }
```

Preload (`window.termia.gitlab`): `overview(opts?: { fresh?: boolean })`, `connect(): Promise<GitlabConnectResult>`, `cancelConnect(): void`, `disconnect(): Promise<GitlabOverview>`.

---

### Task 1: piezas puras de GitLab (API, Llavero y OAuth)

**Archivos:**
- Crear: `src/shared/gitlab.ts`, `src/main/gitlab/oauth.ts`
- Ya creados (rama): `src/main/gitlab/common.ts` (movido de `forge`), `src/main/gitlab/api.ts`, `src/main/gitlab/keychain.ts`
- Pruebas: `tests/unit/gitlabApi.test.ts`, `tests/unit/gitlabOAuth.test.ts`, `tests/integration/gitlabKeychain.test.ts`

**Interfaces:**
- `api.ts`: `ApiDeps = { fetch; apiBase; auth: { kind: 'oauth' | 'pat'; token: string } }`; con `oauth` va `Authorization: Bearer <token>`, con `pat`, `PRIVATE-TOKEN`. `fetchUser`, `fetchMyMergeRequests`, `GitlabAuthError`, `GitlabApiError` como ya están.
- `keychain.ts`: `KeychainItem = { service: string; account: string; label: string }`; `patItem(secret)` = `{ service: 'termia:<secret>', account: 'GITLAB_TOKEN', label: 'TermIA: <secret>' }`; `OAUTH_ITEM = { service: 'termia:gitlab-oauth', account: 'GITLAB_REFRESH', label: 'TermIA: GitLab OAuth' }`; `isTokenFormat`; `readSecret(run, bin, item, env?, keychain?)`, `saveSecret(run, bin, item, value, keychain?)` (por `-i`, con lectura de vuelta), `deleteSecret(run, bin, item, keychain?)`. Leer y borrar filtran por servicio **y** cuenta.
- `oauth.ts`:
  - `pkce(): { verifier: string; challenge: string; state: string }` — `verifier` = base64url de 32 bytes al azar; `challenge` = base64url(SHA-256(verifier)); `state` = base64url de 16 bytes.
  - `authorizeUrl(o: { base: string; appId: string; redirectUri: string; state: string; challenge: string }): string` con `response_type=code`, `scope=read_api`, `code_challenge_method=S256`.
  - `waitForCallback(o: { port: number; state: string; timeoutMs: number; signal: AbortSignal }): Promise<{ code: string; finish: (ok: boolean) => void }>` — `node:http` en `127.0.0.1`. `GET /callback` con el `state` correcto y `code` resuelve; con `error=access_denied` rechaza con `'Cancelaste la autorización en GitLab'`; otro `error`, `'GitLab no autorizó la conexión'`; `state` distinto o ruta distinta responden 400/404 y siguen esperando. Plazo vencido → `'Nadie volvió de GitLab en 5 minutos'`; `signal` abortado → `'Se canceló la conexión'`; `EADDRINUSE` → `'El puerto 7181 está ocupado: cierra lo que lo usa y vuelve a intentar'` (con el puerto real). `finish(ok)` responde la página HTML (en español, sin datos) y cierra el servidor; el servidor también se cierra al rechazar.
  - `exchangeCode(fetch, o: { base; appId; code; verifier; redirectUri }): Promise<OAuthTokens>` y `refreshTokens(fetch, o: { base; appId; refreshToken; redirectUri }): Promise<OAuthTokens>` — `POST <base>/oauth/token`, `application/x-www-form-urlencoded`, `redirect: 'error'`, 10 s. `OAuthTokens = { accessToken: string; refreshToken: string; expiresIn: number }` (`expires_in` ausente → 7200). 400/401 → `GitlabAuthError`; otro error → `GitlabApiError` fijo; respuesta sin tokens o con tokens que no cumplen `isTokenFormat` → `GitlabApiError('GitLab devolvió una respuesta que no se entiende')`.
  - `revokeToken(fetch, o: { base; appId; token }): Promise<void>` — `POST <base>/oauth/revoke`; nunca lanza.

- [ ] **Paso 1: pruebas que fallan.** `gitlabOAuth.test.ts`: `pkce` (largo 43, `challenge` = SHA-256 del `verifier` en base64url, sin `=`); `authorizeUrl` exacta; `waitForCallback` en un puerto libre: la buena resuelve y `finish` responde 200 con "TermIA"; `state` distinto → 400 y sigue; `error=access_denied` rechaza con su texto; plazo corto vence; puerto ocupado da su texto; `exchangeCode` manda el cuerpo exacto (con `code_verifier`) y lee los tokens; `refreshTokens` manda `grant_type=refresh_token` sin `code_verifier`; 400 → `GitlabAuthError`. `gitlabApi.test.ts`: con `auth.kind: 'oauth'` va `Authorization: Bearer` y no `PRIVATE-TOKEN`. Integración: `saveSecret`/`readSecret`/`deleteSecret` con los dos ítems en un llavero temporal, sin que uno pise al otro.
- [ ] **Paso 2:** `npx vitest run tests/unit/gitlabOAuth.test.ts tests/unit/gitlabApi.test.ts` → FALLA.
- [ ] **Paso 3:** implementar.
- [ ] **Paso 4:** esas pruebas y la de integración → verde.
- [ ] **Paso 5:** commit `feat: piezas de GitLab: API, Llavero y OAuth con PKCE`.

### Task 2: `GitlabService` y cableado

**Archivos:**
- Crear: `src/main/gitlab/GitlabService.ts`
- Borrar: `src/main/forge/`, `src/shared/forge.ts`, `tests/unit/{ForgeService,github,gitlab,remote}.test.ts`, `tests/e2e/mrs.spec.ts`, `tests/e2e/fixtures/fake-gh.sh`
- Modificar: `src/main/config/localConfig.ts` (quitar `gitlab.hosts`; agregar `gitlab.aplicacion` con `/^[A-Za-z0-9]{16,128}$/`, `appId: string | null`), `src/main/testOverrides.ts` (quitar `ghBin` y `gitlabApiBase`; agregar `gitlabBase` de `TERMIA_GITLAB_BASE` y `gitlabCallbackPort` de `TERMIA_GITLAB_CALLBACK_PORT`), `src/main/ipc.ts`, `src/main/index.ts`, `src/preload/index.ts`, `src/shared/api.ts`, `src/renderer/src/components/Sidebar.tsx` (lo mínimo para compilar sin la vista vieja) y sus pruebas
- Prueba: `tests/unit/GitlabService.test.ts` (se reescribe)

**Interfaces:** `GitlabService` con deps `{ run, tools, loadConfig, overrides, openExternal: (url: string) => void, focusApp: () => void, fetch?, now? }`. `base` = `overrides.gitlabBase ?? 'https://gitlab.com'`; API `${base}/api/v4`; puerto `overrides.gitlabCallbackPort ?? 7181`; `redirectUri` = `http://127.0.0.1:<puerto>/callback`.
- `overview({ fresh }?)`: token de acceso en memoria vigente (60 s de margen) → úsalo; si no, refresh token del Llavero → `refreshTokens` → guardar el nuevo refresh **antes** de usar el acceso; si no, token personal → `pat`; si no, `disconnected` con `canConnect`. Un 401 con OAuth renueva una vez y reintenta. Renovación rechazada → borra `OAUTH_ITEM` y da `rejected`; token personal rechazado → `rejected`. Caché de 15 s como hoy; `rejected` y `disconnected` no se guardan.
- `connect()`: sin `appId` → `{ ok: false, message: 'Falta gitlab.aplicacion en config.json' }`. Si hay otra conexión esperando, se cancela. `pkce` → `waitForCallback` (5 min) → `openExternal(authorizeUrl)` → `exchangeCode` → `fetchUser` → `saveSecret(OAUTH_ITEM)` → `finish(true)` → `focusApp()` → `{ ok: true, overview }`. Cualquier fallo → `finish(false)` si hubo vuelta, y `{ ok: false, message }` con el texto fijo.
- `cancelConnect()`: aborta la espera.
- `disconnect()`: `revokeToken` del refresh (sin esperar errores), borra `OAUTH_ITEM` y `patItem`, olvida memoria y caché → `{ status: 'disconnected', canConnect }`.
- IPC: `gitlab:overview` (`asFreshOptions`), `gitlab:connect`, `gitlab:cancelConnect` (onChannel), `gitlab:disconnect`. `index.ts`: `openExternal` = `shell.openExternal`; `focusApp` trae la ventana principal al frente.

- [ ] **Paso 1: pruebas que fallan** con `run`, `fetch` y `waitForCallback` reales sobre un puerto libre (o inyectables): sin nada → `disconnected` con `canConnect`; con refresh guardado → renueva, guarda el nuevo y lista con `via: 'oauth'`; acceso vigente no renueva; 401 renueva y reintenta una vez; renovación con 400 → `rejected` y borra el ítem OAuth; solo token personal → `via: 'pat'`; `connect` completo simulando la vuelta del navegador con `fetch` a `http://127.0.0.1:<puerto>/callback?code=c&state=<state de la URL abierta>` → `ok`, refresh guardado por `-i` (nunca en argumentos); `connect` sin `appId`; dos `connect` seguidos dejan uno; `disconnect` revoca y borra ambos ítems.
- [ ] **Paso 2:** `npx vitest run tests/unit/GitlabService.test.ts` → FALLA.
- [ ] **Paso 3:** implementar, cablear y borrar lo viejo.
- [ ] **Paso 4:** `npm run typecheck`, `npm test`, `npm run test:integration` → verde.
- [ ] **Paso 5:** commit `feat: GitLab global en el proceso principal con OAuth y respaldo de token personal`.

### Task 3: la vista

**Archivos:** crear `src/renderer/src/components/gitlab/GitlabView.tsx`, `tests/e2e/gitlab.spec.ts`, `tests/e2e/fixtures/fake-security.sh`; borrar `MergeRequestsView.tsx` y estilos `mr-*` sin uso; modificar `store.ts` (`'mrs'` → `'gitlab'`), `ActivityBar.tsx` (`label: 'GitLab'`), `Sidebar.tsx`, `styles.css`, `README.md` (sección "GitLab": crear la aplicación, `gitlab.aplicacion`, respaldo con `termia-secreto`; sin `hosts`).

**Textos:**
- Título `GITLAB`; conectado `GITLAB · @usuario`; `Actualizar`.
- `disconnected` con `canConnect`: `Conecta TermIA con tu cuenta de gitlab.com para ver tus merge requests.` + `Conectar`. Sin `canConnect`: `Para conectar, agrega en config.json el Application ID de tu aplicación OAuth de gitlab.com (gitlab.aplicacion). El README explica cómo crearla.`
- Esperando: `Autoriza a TermIA en la página de GitLab que se abrió en tu navegador.` + `Cancelar`.
- Error de `connect`: el mensaje + `Conectar`.
- `rejected`: `GitLab ya no acepta la conexión guardada. Vuelve a conectar.` + `Conectar`.
- `ok`: `Mis merge requests abiertos (N)`; vacío `No tienes merge requests abiertos.`; fila-botón con título, `reference · relativeTime(updatedAt)`, marcas `Borrador` y `Con conflictos`; clic → `openExternal(url)`. Con `via: 'pat'`, una línea tenue `Conectado con un token personal.`
- `Desconectar` con `ConfirmDialog`: `¿Desconectar GitLab? TermIA borra sus tokens de GitLab del Llavero.`
- Sondeo `startPolling(load, 60_000)`; `Actualizar` pide `fresh: true`.

- [ ] **Paso 1: e2e que falla** `gitlab.spec.ts`: un servidor HTTP hace de GitLab (`/oauth/token`, `/oauth/revoke`, `/api/v4/user`, `/api/v4/merge_requests`) y acepta solo el token de acceso que él emitió; `fake-security.sh` guarda en `$HOME/.llavero-falso-<servicio>`; `config.json` con `gitlab.aplicacion` inventado; `TERMIA_GITLAB_BASE`, `TERMIA_GITLAB_CALLBACK_PORT` (libre) y `TERMIA_SECURITY_BIN`; `shell.openExternal` registrado con `app.evaluate`. Pasos: vista dice `Conecta TermIA…`; `Conectar` → la URL registrada es la de `/oauth/authorize` con `client_id`, `code_challenge_method=S256` y `scope=read_api`; la prueba hace `GET` al `/callback` con `code` y el `state` de esa URL → la vista muestra `GITLAB · @prueba` y dos filas (una `Borrador`); clic en una fila registra su `web_url`; `Desconectar` → confirmar → `Conecta TermIA…` y el GitLab falso recibió la revocación.
- [ ] **Paso 2:** `npm run build && npx playwright test tests/e2e/gitlab.spec.ts` → FALLA.
- [ ] **Paso 3:** implementar.
- [ ] **Paso 4:** `npm run typecheck`, `npm test`, `npm run build && npx playwright test tests/e2e/gitlab.spec.ts` → verde.
- [ ] **Paso 5:** commit `feat: vista GitLab global con Conectar por OAuth y tus merge requests abiertos`.

### Task 4: cierre

- [ ] `npm run typecheck`, `npm test`, `npm run test:integration`, `npm run test:e2e` en verde.
- [ ] Revisión final de la rama por un revisor nuevo; arreglar lo importante.
- [ ] Registro privado `docs/privado/2026-11-22-gitlab-registro.md`, estado en `CLAUDE.md` y `gitlab.aplicacion` en el `config.json` real cuando el usuario dé el Application ID.
