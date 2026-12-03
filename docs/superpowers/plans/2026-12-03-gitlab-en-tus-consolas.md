# GitLab en tus consolas: plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** la vista GitLab deja la lista global de MRs y muestra, por cada carpeta de consola abierta, los MRs y pipelines de los repos ligados a ella (el de la carpeta, los que tocó Claude y los seguidos a mano), con jobs, log, «Explicar», hallazgos de seguridad, un aviso al terminar cada pipeline y el estado del pipeline en la barra de estado.

**Architecture:**
- **Proceso principal (`src/main/gitlab/`):**
  - el proceso principal arma los grupos por su cuenta: shells vivas → carpeta (`lsof`) → repo local, y sesión de Claude → conversación → referencias;
  - `RepoActivity` consulta GitLab con caché por repo y `PipelineWatch` avisa cuando termina un pipeline que se vio corriendo;
  - `GitlabService` sigue manejando la conexión y entrega todo en el mismo `overview()`, cuyo estado `ok` cambia `mrs` por `groups`.
- **Interfaz:**
  - un estado compartido (`state/gitlabActivity.ts`) consulta cada 15 s si algo corre y cada 60 s si no, y lo leen la vista y la barra de estado;
  - el log de un job abre un tipo de pestaña nuevo, `ciLog`, de solo lectura.

**Tech Stack:** Electron 45, TypeScript, React, CodeMirror 6, vitest (unitarias), Playwright (de punta a punta), API REST v4 y GraphQL de gitlab.com.

**Spec:** `docs/superpowers/specs/2026-12-03-gitlab-en-tus-consolas-design.md`

## Global Constraints

- Todo el texto visible va en español, con ortografía completa.
- El token solo va a gitlab.com (o a `overrides.gitlabBase` en pruebas), sin seguir redirecciones (`redirect: 'error'`), y ningún cuerpo de error de GitLab llega a un mensaje: los mensajes son fijos, como en `api.ts`.
- El permiso sigue siendo `read_api`. No se agrega ninguna acción de escritura.
- Nada del contenido de una conversación de Claude se guarda ni sale de la Mac. Solo se extraen rutas y números de proyecto, y viven en memoria.
- `gitlab-seguimiento.json` guarda solo lo que el usuario hace a mano: seguidos `{ clon, proyecto }` y ocultos `proyecto`, por carpeta.
- Ventana de la vía automática: 12 horas (`AUTO_WINDOW_MS = 12 * 60 * 60_000`). Pipelines propios y MRs aceptados: últimas 24 horas (`RECENT_MS = 24 * 60 * 60_000`).
- Ritmo: la interfaz consulta cada 15 s con algún pipeline sin terminar a la vista y cada 60 s si no, solo con la ventana enfocada (`startPolling`). En el proceso principal, los datos lentos de un repo (MRs, pipelines propios, MRs aceptados, pipeline de la rama) se reusan durante 45 s, y un pipeline sin terminar se vuelve a pedir si tiene más de 12 s. Los pipelines terminados, sus jobs y sus hallazgos se guardan en caché sin vencer, con un tope de 500 entradas.
- Tope de repos por grupo: se consultan y muestran 8 (`REPOS_PER_GROUP = 8`). El resto va como `deferred` hasta que se despliega «y N repos más».
- El final del log que se baja: 256 KiB (`LOG_TAIL_BYTES = 262_144`). A «Explicar» van los últimos 12 000 caracteres, ya con los secretos ocultos (`redactSecrets`, `redactPemBlocks`).
- Severidades que se muestran: `critical`, `high`, `medium`, `low`. Las demás se ignoran.
- `MergeState` sale solo de `detailed_merge_status`.
- Lo publicado no nombra empresas, grupos ni proyectos reales. Los ejemplos son `grupo/api-pagos`, `grupo/centro-de-control` y similares.
- Las pruebas nunca llaman a gitlab.com ni leen `~/.claude` real: usan `fetch` falso, carpetas personales temporales y el GitLab falso de `tests/e2e/gitlab.spec.ts`.
- Las pruebas de punta a punta abren ventanas que roban el foco: avisarle al usuario antes de correr la suite completa.

## Review Focus

1. **Una conversación de Claude enorme o a medio escribir** (última línea cortada, líneas que no son JSON, varios MB): no se cuelga ni se lee entera dos veces. Se lee el final (16 MiB la primera vez) y después solo lo nuevo. → prueba en la Task 3.
2. **Un `id` numérico que no es de proyecto** (`mcp__gitlab__get_merge_request {id: 43}`): no se resuelve como proyecto. → prueba en la Task 3.
3. **Dos consolas en la misma carpeta, y una que hace `cd` a otro repo:** dos consolas en una misma carpeta forman un solo grupo, y al hacer `cd` la consola pasa al grupo de su carpeta nueva en la próxima vuelta, sin duplicar repos. → prueba en la Task 4.
4. **Un pipeline que pasa de corriendo a terminado mientras la ventana está oculta:** avisa una sola vez, también si la interfaz también lo vio terminar. → prueba en la Task 5.
5. **GitLab responde 403 o 404 para un proyecto** (sin acceso, o un número que ya no existe): ese repo muestra «No se pudo leer este proyecto» y los demás siguen bien. → prueba en la Task 5.

---

### Task 1: Tipos compartidos y el cliente de la API

**Files:**
- Modify: `src/shared/gitlab.ts`
- Modify: `src/main/gitlab/api.ts`
- Test: `tests/unit/gitlabApi.test.ts`

**Interfaces:**
- Produces (en `src/shared/gitlab.ts`; `GitlabMr` y `fetchMyMergeRequests` se borran):
  ```ts
  export type PipelineStatus = 'created' | 'waiting_for_resource' | 'preparing' | 'pending' | 'running' | 'success' | 'failed' | 'canceled' | 'skipped' | 'manual' | 'scheduled' | 'unknown'
  export const FINAL_STATUSES: readonly PipelineStatus[] = ['success', 'failed', 'canceled', 'skipped']
  export type Severity = 'critical' | 'high' | 'medium' | 'low'
  export interface SecurityCounts { critical: number; high: number; medium: number; low: number }
  export interface GitlabJob { id: number; name: string; stage: string; status: PipelineStatus; url: string | null }
  export interface GitlabPipeline {
    id: number; projectId: number; ref: string; status: PipelineStatus; url: string | null
    updatedAt: string | null; finishedAt: string | null
    progress: { done: number; total: number; stage: string | null } | null // null si no se pidieron los jobs
    failedJobs: GitlabJob[]
    security: SecurityCounts | null // null: sin hallazgos o GitLab no los da
  }
  export type MergeState = 'mergeable' | 'conflict' | 'draft' | 'approvals' | 'discussions' | 'pipeline-running' | 'pipeline-failed' | 'checking' | 'other'
  export interface GitlabMrItem { iid: number; title: string; source: string; target: string; url: string | null; state: MergeState; pipeline: GitlabPipeline | null }
  export type RepoOrigin = 'folder' | 'claude' | 'manual'
  export interface GitlabRepoBlock {
    projectPath: string; projectId: number | null; name: string; origin: RepoOrigin
    clone: string | null; branch: string | null; lastActive: number
    missing: boolean // seguido a mano cuyo clon ya no existe o dejó de ser de gitlab.com
    deferred: boolean // fuera del tope: sin datos hasta desplegar
    error: string | null
    mrs: GitlabMrItem[]; pipelines: GitlabPipeline[] // pipelines que no son de un MR
    branchPipeline: GitlabPipeline | null; branchMr: number | null // para la barra de estado
  }
  export interface GitlabConsoleGroup { folder: string; consoleIds: string[]; repos: GitlabRepoBlock[] }
  export interface SecurityFinding { title: string; severity: Severity; scanner: string | null; file: string | null; url: string | null }
  export interface PipelineDetail {
    stages: { name: string; jobs: GitlabJob[] }[]
    bridges: { job: GitlabJob; downstream: { projectId: number; pipelineId: number; status: PipelineStatus; url: string | null } | null }[]
    findings: SecurityFinding[] | null
  }
  ```
  - El estado `ok` de `GitlabOverview` pasa a `{ status: 'ok'; user: string; via: 'oauth' | 'pat'; canConnect: boolean; groups: GitlabConsoleGroup[] }`. Los demás estados no cambian.
- Produces (en `src/main/gitlab/api.ts`; todas reciben `ApiDeps` y lanzan `GitlabAuthError` o `GitlabApiError` como `get`):
  - `getText(d, path, maxBytes): Promise<string>`: igual que `get`, pero devuelve texto. Pide el final con `Range: bytes=-<maxBytes>` y, si GitLab devuelve el log entero, se queda con los últimos `maxBytes`.
  - `graphql(d, query, variables): Promise<unknown>`: `POST` a `${apiBase sin /api/v4}/api/graphql`, con las mismas cabeceras y reglas. Un cuerpo con `errors` lanza `GitlabApiError('GitLab no pudo responder la consulta')`.
  - `fetchProject(d, idOrPath): Promise<{ id: number; path: string; name: string }>`.
  - `fetchOpenMrs(d, projectId): Promise<RawMr[]>`: `state=opened&order_by=updated_at&per_page=50`.
  - `fetchMergedMrs(d, projectId, user, since): Promise<RawMr[]>`: `state=merged&author_username=<user>&updated_after=<ISO>`.
  - `fetchMrPipeline(d, projectId, iid): Promise<RawPipeline | null>`: el primero de `/merge_requests/:iid/pipelines?per_page=1`.
  - `fetchPipelines(d, projectId, q: { username?: string; ref?: string; updatedAfter?: string; perPage: number }): Promise<RawPipeline[]>`.
  - `fetchPipeline(d, projectId, pipelineId): Promise<RawPipeline>`.
  - `fetchJobs(d, projectId, pipelineId): Promise<GitlabJob[]>`: `per_page=100`.
  - `fetchBridges(d, projectId, pipelineId): Promise<PipelineDetail['bridges']>`.
  - `fetchJobLogTail(d, projectId, jobId, maxBytes): Promise<string>`.
  - `fetchFindings(d, projectPath, pipelineIid): Promise<SecurityFinding[] | null>`: GraphQL `project(fullPath) { pipeline(iid) { securityReportFindings(first: 100) { nodes { title severity scanner { name } location { ... on VulnerabilityLocationSast { file } ... on VulnerabilityLocationDependencyScanning { file } ... on VulnerabilityLocationSecretDetection { file } } } } } }`. Devuelve `null` si el campo viene `null` o GraphQL da error.
  - `RawMr` y `RawPipeline` son interfaces internas de `api.ts` con lo que se usa: `iid`, `title`, `source_branch`, `target_branch`, `web_url`, `detailed_merge_status`, `author.username`, `assignees[].username`, `merged_at`; y `id`, `iid`, `project_id`, `ref`, `status`, `web_url`, `updated_at`, `finished_at`.
  - `mergeStateOf(detailed: unknown): MergeState`:
    - `mergeable` → `mergeable`;
    - `conflict` → `conflict`;
    - `draft_status` → `draft`;
    - `not_approved` y `requested_changes` → `approvals`;
    - `discussions_not_resolved` → `discussions`;
    - `ci_still_running` → `pipeline-running`;
    - `ci_must_pass` → `pipeline-failed`;
    - `checking`, `unchecked` y `preparing` → `checking`;
    - lo demás → `other`.
  - `statusOf(x: unknown): PipelineStatus`: el texto en minúsculas si es uno de la lista; si no, `unknown`.

- [ ] **Step 1: Escribir las pruebas que fallan** en `tests/unit/gitlabApi.test.ts`, con un `fetch` falso que registra la URL, el método y las cabeceras:
  - `getText pide el final con Range y recorta si llega entero`: una respuesta de 300 bytes con `maxBytes` 100 da los últimos 100, y la cabecera `Range` es `bytes=-100`.
  - `graphql va a /api/graphql con POST y Bearer`: con `apiBase` `https://gitlab.com/api/v4`, la URL es `https://gitlab.com/api/graphql`, `method` `POST` y el cuerpo lleva `query` y `variables`.
  - `graphql con errors lanza un mensaje fijo`: `{ errors: [{ message: 'token glpat-x' }] }` lanza `GitlabApiError` con el mensaje `GitLab no pudo responder la consulta`, que no contiene `glpat`.
  - `fetchFindings devuelve null si no hay pipeline o falla`.
  - `fetchFindings ignora severidades info y unknown`.
  - `mergeStateOf traduce cada estado` (una fila por cada valor de la lista de arriba).
  - `statusOf da unknown para lo desconocido`.
  - `fetchJobs limpia nombres y etapas`: un nombre con `\u001b[31m` llega sin el código de control.
  - `las nuevas consultas no siguen redirecciones`: un 302 lanza `GitlabApiError`.
- [ ] **Step 2: Correr y ver que fallan:** `npx vitest run tests/unit/gitlabApi.test.ts`. Debe dar FAIL porque las funciones no existen.
- [ ] **Step 3: Implementar los tipos de `src/shared/gitlab.ts` y las funciones de `api.ts`.** Todo texto que viene de GitLab pasa por `text()` y todo enlace por `safeUrl(x, HOST)`. `get` se reparte en un `request` común que reciben `get`, `getText` y `graphql`.
- [ ] **Step 4: Correr y ver que pasan:** `npx vitest run tests/unit/gitlabApi.test.ts`. Debe dar PASS. Después correr `npm run typecheck`: los errores que queden deben ser solo los de `GitlabService.ts` y `GitlabView.tsx`, que se arreglan en las Tasks 5 y 6. Anotarlos.
- [ ] **Step 5: Commit**: `git commit -m "feat: el cliente de GitLab lee pipelines, jobs, logs y hallazgos de seguridad"`.

### Task 2: El repo local de una carpeta

**Files:**
- Create: `src/main/gitlab/localRepos.ts`
- Test: `tests/unit/gitlabLocalRepos.test.ts`

**Interfaces:**
- Produces:
  - `gitlabProjectFromRemote(url: string, host = 'gitlab.com'): string | null`. Acepta `git@gitlab.com:g/s/p.git`, `ssh://git@gitlab.com/g/p.git`, `ssh://git@gitlab.com:22/g/p` y `https://gitlab.com/g/p(.git)`. Devuelve `g/s/p`, sin `.git` ni barra final. Rechaza otro host, `..`, usuario y clave en https, y rutas de un solo segmento.
  - `interface LocalRepo { root: string; branch: string | null; project: string | null }`. `project` es la ruta de gitlab.com, o `null` si ningún remote es de gitlab.com.
  - `class LocalRepos`, construida con `{ run: typeof runCommand; env: () => Promise<Record<string,string>>; now?: () => number; host?: string }`:
    - `resolve(path: string): Promise<LocalRepo | null>`: sube hasta la primera carpeta que existe y corre `git -C <dir> rev-parse --show-toplevel`. Después lee `git -C <root> config --get-regexp ^remote\..*\.url$`: primero `origin` y si no, el primer remote de gitlab.com. La rama sale de `git -C <root> symbolic-ref --quiet --short HEAD` (en un commit suelto, `null`).
    - Caché por raíz de 30 s, y por ruta → raíz de 30 s. Un `null` también se guarda 30 s.
    - Tiempo límite de 1500 ms por comando. Nunca corre nada que el repo configure: solo `rev-parse`, `config --get-regexp` y `symbolic-ref`.

- [ ] **Step 1: Escribir las pruebas que fallan:**
  - `gitlabProjectFromRemote acepta las cuatro formas`;
  - `rechaza github.com, rutas de un segmento y ..`;
  - `resolve sube hasta una carpeta que existe`: un archivo que ya no existe resuelve desde su carpeta padre;
  - `resolve prefiere origin y si no, el primer remote de gitlab.com`;
  - `resolve da project null sin remote de gitlab.com`;
  - `resolve guarda en caché 30 s`: dos llamadas dentro de los 30 s corren `rev-parse` una sola vez.

  `run` es falso, con respuestas por argumentos.
- [ ] **Step 2: Correr y ver que fallan:** `npx vitest run tests/unit/gitlabLocalRepos.test.ts`. Debe dar FAIL.
- [ ] **Step 3: Implementar** `src/main/gitlab/localRepos.ts`.
- [ ] **Step 4: Correr y ver que pasan.** Debe dar PASS.
- [ ] **Step 5: Commit**: `git commit -m "feat: el repo de gitlab.com de cada carpeta, con su rama"`.

### Task 3: Lo que Claude tocó: referencias de una conversación

**Files:**
- Create: `src/main/gitlab/transcriptRefs.ts`
- Test: `tests/unit/gitlabTranscriptRefs.test.ts`

**Interfaces:**
- Produces:
  - `interface TranscriptRefs { projects: Map<string, number>; paths: Map<string, number> }`. La clave es una ruta de proyecto (`g/p`) o un número en texto (`'123'`); en `paths`, una ruta absoluta local. El valor es la hora más reciente en ms.
  - `extractRefs(lines: readonly string[], opts: { since: number; sessionCwd: string; home: string }): TranscriptRefs`. Recorre cada línea JSON con `message.content[]` de tipo `tool_use` y `timestamp` ≥ `since`:
    - **herramientas GitLab** (`name` contiene `gitlab`, sin importar mayúsculas):
      - un número solo se toma de `project_id`, y solo si es un entero positivo o un texto de dígitos;
      - de `project_id`, `id`, `project`, `full_path`, `fullPath` y `projectPath` se toman rutas: textos con `/`, sin espacios y de hasta 255 caracteres;
    - **`file_path`** de `Read`, `Edit`, `Write` y `NotebookEdit`, si es absoluto;
    - **`command` de `Bash`:** cada `cd <arg>` y `git -C <arg>`, con comillas simples o dobles quitadas. `~` y `~/` se expanden con `home`, y lo relativo se resuelve contra `sessionCwd`. Un argumento con `$` o con comodines `*?` se ignora.
    - Una línea que no es JSON, sin `timestamp` válido o con otra forma se salta sin error.
  - `class TranscriptTail`, construida con `{ readSlice?: (file, start, length) => Promise<string>; size?: (file) => Promise<number> }`:
    - `read(file: string): Promise<string[]>` devuelve las líneas completas nuevas desde la última lectura.
    - La primera lectura de un archivo toma los últimos 16 MiB (`FIRST_READ_BYTES = 16 * 1024 * 1024`) y descarta la primera línea, que puede venir cortada.
    - Guarda el desplazamiento por archivo. Si el archivo encogió, vuelve a empezar desde el final.
    - Una última línea sin `\n` no se devuelve: se vuelve a leer la próxima vez.
    - `forget(file)` borra el desplazamiento.

- [ ] **Step 1: Escribir las pruebas que fallan**, con líneas inventadas que imitan el formato de Claude Code 2.1.333:
  - `toma project_id numérico y rutas de las herramientas gitlab` (`mcp__gitlab__list_pipelines {project_id: '123'}` y `mcp__GitLab-Sec__x {project: 'grupo/api'}`);
  - `no toma un id numérico` (`mcp__gitlab__get_merge_request {id: 43}` → `projects` vacío). Es el foco de revisión 2;
  - `toma file_path absolutos de Read y Edit`;
  - `toma cd y git -C de Bash, relativos a la carpeta de la sesión` (`cd ../vecinos/api-pagos && git status` con `sessionCwd` `/u/centro` da `/u/vecinos/api-pagos`);
  - `ignora argumentos con $ o comodines`;
  - `respeta la ventana de tiempo` (una línea anterior a `since` no cuenta);
  - `se queda con la hora más reciente de cada referencia`;
  - `salta líneas cortadas y que no son JSON` (foco de revisión 1);
  - `TranscriptTail lee solo lo nuevo` (dos lecturas seguidas: la segunda solo trae lo agregado);
  - `TranscriptTail no devuelve la línea sin terminar`;
  - `TranscriptTail lee solo el final la primera vez` (un archivo de 20 MiB falso con `size` y `readSlice`: la lectura pide desde 4 MiB). Es el foco de revisión 1;
  - `TranscriptTail empieza de nuevo si el archivo encoge`.
- [ ] **Step 2: Correr y ver que fallan:** `npx vitest run tests/unit/gitlabTranscriptRefs.test.ts`. Debe dar FAIL.
- [ ] **Step 3: Implementar** `src/main/gitlab/transcriptRefs.ts`. El `readSlice` y el `size` por omisión usan `fs/promises` (`open` y `stat`), como `src/main/claude/sessions.ts`.
- [ ] **Step 4: Correr y ver que pasan.** Debe dar PASS.
- [ ] **Step 5: Commit**: `git commit -m "feat: los proyectos de GitLab que Claude tocó en una conversación"`.

### Task 4: Qué repos van con cada consola

**Files:**
- Create: `src/main/gitlab/FollowStore.ts`
- Create: `src/main/gitlab/ConsoleLinks.ts`
- Test: `tests/unit/gitlabFollowStore.test.ts`, `tests/unit/gitlabConsoleLinks.test.ts`

**Interfaces:**
- Consumes: `LocalRepos` (Task 2), `extractRefs` y `TranscriptTail` (Task 3), `ClaudeResume` (`src/shared/layout.ts`), `encodeProjectDir` (`src/main/claude/sessions.ts`).
- Produces:
  - `class FollowStore`, construida con `{ file: string }`:
    - `load(): Promise<void>`: un archivo que falta o está dañado empieza vacío y no lanza.
    - `followed(folder): Array<{ clone: string; project: string }>`.
    - `hidden(folder): Set<string>`.
    - `follow(folder, clone, project): Promise<void>`: lo agrega y lo saca de ocultos.
    - `hide(folder, project): Promise<void>`: lo agrega a ocultos y lo saca de seguidos.
    - Escribe con archivo temporal y `rename`, con modo `0o600`.
    - Formato: `{ "version": 1, "carpetas": { "<folder>": { "seguidos": [{ "clon", "proyecto" }], "ocultos": ["g/p"] } } }`. Tope: 200 carpetas y 50 entradas por lista.
  - `interface LinkedRepo { ref: string; origin: RepoOrigin; clone: string | null; branch: string | null; lastActive: number; missing: boolean }`. `ref` es una ruta `g/p` o un número en texto; `missing` es `true` solo para un seguido a mano cuyo clon ya no resuelve a un repo de gitlab.com.
  - `interface LinkedGroup { folder: string; consoleIds: string[]; own: LocalRepo | null; repos: LinkedRepo[] }`.
  - `class ConsoleLinks`, construida con:
    ```ts
    {
      consoles: () => Promise<Map<string, string>>       // consoleId → carpeta actual de su shell
      sessions: () => Promise<Map<string, ClaudeResume>> // consoleId → sesión de Claude viva
      repos: LocalRepos
      tail: TranscriptTail
      follows: FollowStore
      projectsDir: string
      home: string
      now?: () => number
    }
    ```
    - `groups(): Promise<LinkedGroup[]>`.
    - La carpeta del grupo es la raíz del repo de la carpeta de la consola, o esa carpeta si no hay repo.
    - Recuerda en memoria, por consola, cada sesión vista (`Map<consoleId, Map<transcriptPath, { cwd }>>`) y las referencias acumuladas de cada conversación (`Map<transcriptPath, TranscriptRefs>`).
    - Olvida las consolas que ya no aparecen y las conversaciones que ninguna consola usa (`tail.forget`).
    - Orden de cada grupo:
      1. el repo de la carpeta (`origin: 'folder'`, `lastActive` = ahora);
      2. los seguidos a mano (`manual`);
      3. los de Claude (`claude`).

      Los de Claude que ya son de la carpeta o seguidos no se repiten, y los ocultos se sacan. Las rutas locales se resuelven con `repos.resolve` y quedan solo si tienen `project`. Las referencias de más de 12 h se descartan.
    - Un seguido cuyo clon ya no resuelve sale con `clone`, `branch: null`, `ref` = su `project` y `missing: true`. La Task 5 lo copia al bloque, sin pedir sus MRs ni pipelines.

- [ ] **Step 1: Escribir las pruebas que fallan:**
  - `FollowStore empieza vacío con un archivo dañado`;
  - `follow saca de ocultos y hide saca de seguidos`;
  - `escribe con modo 600`;
  - `ConsoleLinks agrupa dos consolas de la misma carpeta` (foco de revisión 3);
  - `una consola que cambia de carpeta cambia de grupo en la vuelta siguiente` (foco de revisión 3);
  - `el repo de la carpeta va primero, luego los manuales y luego los de Claude`;
  - `los de Claude no repiten el de la carpeta ni los manuales, y respetan los ocultos`;
  - `una sesión que terminó sigue contando sus referencias durante 12 h`: el mapa de `sessions` ya no la trae, pero la consola sigue viva;
  - `al cerrar la consola se olvidan sus sesiones` (se llama a `tail.forget`);
  - `una ruta local sin remote de gitlab.com no aparece`.
- [ ] **Step 2: Correr y ver que fallan.** Debe dar FAIL.
- [ ] **Step 3: Implementar** `FollowStore.ts` y `ConsoleLinks.ts`.
- [ ] **Step 4: Correr y ver que pasan.** Debe dar PASS.
- [ ] **Step 5: Commit**: `git commit -m "feat: los repos de cada consola: su carpeta, lo que tocó Claude y los seguidos a mano"`.

### Task 5: La actividad de cada repo, el aviso y el servicio

**Files:**
- Create: `src/main/gitlab/RepoActivity.ts`
- Create: `src/main/gitlab/PipelineWatch.ts`
- Modify: `src/main/gitlab/GitlabService.ts` (`list` pasa a armar `groups`; métodos nuevos)
- Modify: `src/main/claude/ClaudeExplainer.ts` (`startJob`, `buildJobExplainPrompt`)
- Modify: `src/shared/settings.ts`, `src/main/settings/*` (ajuste `pipelineNotices`, por omisión `true`)
- Modify: `src/main/ipc.ts`, `src/preload/index.ts`, `src/shared/api.ts`, `src/main/index.ts`
- Test: `tests/unit/gitlabRepoActivity.test.ts`, `tests/unit/gitlabPipelineWatch.test.ts`, `tests/unit/GitlabService.test.ts`, `tests/unit/ClaudeExplainer.test.ts`, `tests/unit/settings.test.ts`

**Interfaces:**
- Consumes: Tasks 1 a 4.
- Produces:
  - `class RepoActivity`, construida con `{ now?: () => number }`. `load(api: ApiDeps, user: string, repo: LinkedRepo, project: { id: number; path: string; name: string }): Promise<GitlabRepoBlock>` arma el bloque según la spec:
    - **MRs:** los abiertos de los que `user` es autor o asignado, más el de la rama del clon. Cada uno con el pipeline de `fetchMrPipeline`.
    - **Pipelines:** los propios de 24 h (`username`), más el último de la rama destino de cada MR aceptado en 24 h y del que `user` es autor, sin repetir ids ni los de un MR. Si no queda ninguno, el último de la rama del clon.
    - **Para la barra de estado:** `branchPipeline` es el último de la rama del clon y `branchMr` el iid de su MR abierto.
    - **Jobs:** se piden solo para los pipelines sin terminar (progreso) y los fallidos (`failedJobs`).
    - **Hallazgos:** `fetchFindings` solo para los pipelines terminados, y se cuentan por severidad. Un resultado `null` o sin ninguno da `security: null`.
    - **Caché:** la del Global Constraints.
    - **Errores:** un error de un repo (403, 404 o 5xx) da `error: 'No se pudo leer este proyecto'` y listas vacías. Un `GitlabAuthError` se relanza.
  - `class PipelineWatch`, construida con `{ notify: (n: { title: string; body: string; projectId: number; pipelineId: number }) => void }`:
    - `observe(entries: Array<{ pipeline: GitlabPipeline; repo: string; label: string; failedJob: string | null }>): void` (`repo` es el nombre corto del proyecto);
    - `watching(): Array<{ projectId: number; pipelineId: number }>`.
    - Avisa una sola vez por pipeline, cuando uno que vio con un estado que no está en `FINAL_STATUSES` aparece en `success`, `failed` o `canceled`. `skipped` no avisa.
    - Título:
      - `✓ <nombre>: pasó el pipeline de <label>`;
      - `✗ <nombre>: falló el pipeline de <label>`;
      - `■ <nombre>: se canceló el pipeline de <label>`.

      `label` es `!<iid>` o la rama. El cuerpo es el job que falló, si lo hay, y `· hace un momento`.
    - Tope: 6 avisos por minuto. Lo que se pasa del tope se descarta.
  - En `GitlabService` (dependencias nuevas: `links: ConsoleLinks`, `activity: RepoActivity`, `watch: PipelineWatch`, `explain: (r: JobExplainRequest) => Promise<string>`):
    - `overview({ fresh, expand })`: arma `groups`. Por cada `LinkedGroup`:
      - resuelve cada `ref` con `fetchProject` (caché en memoria por número y por ruta, que no vence);
      - saca los ocultos ya resueltos y los repetidos tras resolver números;
      - carga los primeros `REPOS_PER_GROUP`, o todos si `expand` incluye esa carpeta (la carpeta queda expandida durante esta apertura);
      - el resto va con `deferred: true`;
      - pasa a `watch.observe` cada pipeline cargado.
    - `pipeline(projectId, pipelineId): Promise<PipelineDetail>`.
    - `jobLog(projectId, jobId): Promise<string>`: el final, con `redactPemBlocks` y `redactSecrets` y sin códigos ANSI ni de control (salvo `\n` y `\t`).
    - `explainJob(projectId, jobId): Promise<string>`: el id de la explicación.
    - `follow(consoleId): Promise<{ ok: boolean; message?: string }>`: abre el selector de carpetas en el proceso principal (`dialog.showOpenDialog`, solo carpetas). Si la carpeta elegida no es un clon de gitlab.com, responde `{ ok: false, message: 'Esa carpeta no es un clon de un repo de gitlab.com' }`.
    - `hide(folder, projectPath): Promise<void>`.
    - `pipeline`, `jobLog` y `explainJob` aceptan solo proyectos que están en el último `overview`. Cualquier otro responde `GitlabApiError('Ese proyecto no está en tus consolas')`.
    - `startWatchLoop()` y `stopWatchLoop()`: cada 15 s, si `watch.watching()` no está vacío, pide `fetchPipeline` de cada uno (como máximo 20) y llama a `observe`. Si hay pipelines por mirar, también corre con la ventana oculta.
  - `ClaudeExplainer.startJob(r: JobExplainRequest): Promise<string>`, con `interface JobExplainRequest { project: string; job: string; stage: string; ref: string; log: string }` en `src/shared/explain.ts`. `buildJobExplainPrompt` empieza con `Un job de CI de GitLab falló. Explícame qué falló y cómo arreglarlo, en español, en texto plano, en menos de 12 líneas.`, sigue con `Proyecto:`, `Job:`, `Etapa:` y `Rama:`, y termina con el final del log, con las mismas reglas de recorte y redacción que `buildExplainPrompt`.
  - IPC y API de la interfaz (`window.termia.gitlab`):
    - `overview(opts?: { fresh?: boolean; expand?: string[] })`;
    - `pipeline(projectId, pipelineId)`, `jobLog(projectId, jobId)` y `explainJob(projectId, jobId)`;
    - `follow(consoleId)` y `hide(folder, projectPath)`;
    - `onRevealPipeline(cb: (p: { projectId: number; pipelineId: number }) => void)`.

    Los argumentos se validan en `ipc.ts`: enteros positivos, un `consoleId` que existe, una ruta absoluta y una ruta de proyecto con `/`.
  - Ajuste `pipelineNotices: boolean` (por omisión `true`). El aviso se muestra solo si `pipelineNotices` y `notifications` están encendidos, y con sonido según `notificationSound`. Un clic hace `revealWindow` y manda `gitlab:revealPipeline`.

- [ ] **Step 1: Escribir las pruebas que fallan:**
  - en `gitlabRepoActivity.test.ts`, con `fetch` falso:
    - `muestra los MRs propios y asignados, y el de la rama del clon aunque sea de otro`;
    - `no repite un pipeline de MR en la lista de pipelines`;
    - `suma el pipeline de la rama destino de un MR aceptado hace menos de 24 h`;
    - `sin nada, muestra el último pipeline de la rama del clon`;
    - `pide jobs solo de pipelines sin terminar o fallidos`;
    - `un 404 deja error en ese repo y no corta los demás` (foco de revisión 5);
    - `reusa los datos lentos 45 s y repide un pipeline corriendo pasados 12 s`.
  - en `gitlabPipelineWatch.test.ts`:
    - `avisa una vez cuando un pipeline visto corriendo termina` (foco de revisión 4: dos `observe` con el mismo final dan un solo aviso);
    - `no avisa un pipeline que ya llegó terminado`;
    - `skipped no avisa`;
    - `tope de 6 por minuto`.
  - en `GitlabService.test.ts`, con los existentes adaptados a `groups`:
    - `overview arma grupos con el repo de la carpeta`;
    - `resuelve un número de proyecto una sola vez`;
    - `saca los ocultos después de resolver números`;
    - `carga 8 repos y deja el resto deferred, salvo con expand`;
    - `jobLog rechaza un proyecto que no está en las consolas`;
    - `jobLog oculta un token glpat- del log`;
    - `el bucle de vigilancia consulta con la ventana oculta`.
  - en `ClaudeExplainer.test.ts`: `buildJobExplainPrompt lleva proyecto, job, etapa y rama, y oculta secretos`.
  - en `settings.test.ts`: `pipelineNotices es true por omisión y acepta solo booleanos`.
- [ ] **Step 2: Correr y ver que fallan:** `npx vitest run tests/unit/gitlabRepoActivity.test.ts tests/unit/gitlabPipelineWatch.test.ts tests/unit/GitlabService.test.ts tests/unit/ClaudeExplainer.test.ts tests/unit/settings.test.ts`. Debe dar FAIL.
- [ ] **Step 3: Implementar.** Cómo se conecta en `src/main/index.ts`:
  - `ConsoleLinks.consoles` usa `ptyManager.shellPids()` y `lsofCwds(runCommand, pids)`;
  - `sessions` usa `lookupSessions(shellPids, sessionFinder)`;
  - `projectsDir` y `home` son los de `sessionFinder`;
  - `FollowStore` vive en `join(app.getPath('userData'), 'gitlab-seguimiento.json')`;
  - el bucle de vigilancia arranca al conectar y se detiene en `will-quit`.
- [ ] **Step 4: Correr y ver que pasan.** Correr `npm test` y `npm run typecheck`: las unitarias deben quedar en verde, y solo debe quedar el error de `GitlabView.tsx`.
- [ ] **Step 5: Commit**: `git commit -m "feat: la actividad de GitLab por consola, el aviso al terminar un pipeline y Explicar un job"`.

### Task 6: La vista GitLab nueva

**Files:**
- Create: `src/renderer/src/state/gitlabActivity.ts`
- Create: `src/renderer/src/components/gitlab/ConsoleGroup.tsx`, `RepoBlock.tsx`, `PipelineRow.tsx`, `gitlabFormat.ts`
- Modify: `src/renderer/src/components/gitlab/GitlabView.tsx`
- Modify: `src/renderer/src/components/consoles/ConsoleMenu.tsx` («Seguir repo de GitLab…»)
- Modify: `src/renderer/src/styles.css`
- Test: `tests/unit/gitlabFormat.test.ts`

**Interfaces:**
- Consumes: `window.termia.gitlab.*` (Task 5), `appStore` (orden de pestañas, consola activa, colores por carpeta).
- Produces:
  - `useGitlabActivity(): { overview: GitlabOverview | null; refreshing: boolean }`.
  - `refreshGitlab(opts?: { fresh?: boolean; expand?: string[] }): void`.
  - El sondeo arranca con el primer suscriptor y para con el último. Usa `startPolling`, con 15 s si algún pipeline de `groups` no está en `FINAL_STATUSES` y 60 s si no: cuando cambia el ritmo, se rearma.
  - `gitlabFormat.ts`:
    - `orderGroups(groups, tabOrder, activeId): GitlabConsoleGroup[]`: el grupo de la consola activa primero; los demás, por la primera pestaña de cada grupo;
    - `statusIcon(s: PipelineStatus): { glyph: string; tone: 'ok' | 'fail' | 'run' | 'muted' }`: `✓` ok, `✗` fail, `⟳` run (`running`, `pending`, `created`, `preparing`, `waiting_for_resource`), `■` muted (`canceled`), `»` muted (`skipped`), `▶` muted (`manual`, `scheduled`), `?` muted;
    - `mergeLabel(s: MergeState): string`: `listo para merge`, `con conflictos`, `borrador`, `faltan aprobaciones`, `discusiones abiertas`, `pipeline en curso`, `pipeline falló`, `revisando` y `''` para `other`;
    - `securityLine(c: SecurityCounts): string | null`: por ejemplo `1 crítica · 2 altas`, con singular y plural (crítica/críticas, alta/altas, media/medias, baja/bajas), omitiendo los ceros, y `null` si todo es 0;
    - `progressText(p: GitlabPipeline, now: number): string`: `3/5 build` sin terminar y `hace 6 min` terminado (con `relativeTime`).
- Qué se ve: lo de la spec («Qué se ve › La vista GitLab»), con estos `data-testid`:
  - `gitlab-group`, que lleva `data-folder`;
  - `gitlab-repo`, que lleva `data-project`;
  - `gitlab-mr`, `gitlab-pipeline` y `gitlab-job-failed`;
  - `gitlab-security`, `gitlab-more-repos`, `gitlab-follow` y `gitlab-hide`;
  - `gitlab-empty`.
  - **Desplegar un pipeline** llama a `pipeline()` y muestra etapas, jobs y bridges, con su pipeline hijo desplegable. El job fallido va abierto, con **Ver log** (Task 7) y **Explicar** (Task 7).
  - **La ×:** si el repo es `manual`, pide confirmación con `ConfirmDialog` («¿Dejar de seguir <nombre> en esta carpeta?»).
  - **«+ Seguir otro repo…»** y el ítem del ⋮ llaman a `follow(consoleId)` y, si responde `ok: false`, muestran el mensaje.
  - **Lo que no cambia:** el bloque de conexión, el usuario, Actualizar y Desconectar.

- [ ] **Step 1: Escribir las pruebas que fallan** en `tests/unit/gitlabFormat.test.ts`:
  - `orderGroups pone primero el de la consola activa y luego por pestañas`;
  - `statusIcon cubre cada estado`;
  - `mergeLabel traduce cada estado`;
  - `securityLine usa singular y plural y omite ceros`;
  - `progressText con y sin terminar`.
- [ ] **Step 2: Correr y ver que fallan.** Debe dar FAIL.
- [ ] **Step 3: Implementar** `gitlabFormat.ts`, el estado y los componentes.
- [ ] **Step 4: Correr y ver que pasan.** Correr `npm test` y `npm run typecheck`: deben quedar sin errores.
- [ ] **Step 5: Commit**: `git commit -m "feat: la vista GitLab muestra lo que se mueve en tus consolas"`.

### Task 7: El log en una pestaña y Explicar un job

**Files:**
- Modify: `src/renderer/src/state/store.ts`:
  - `TabRef` suma `{ kind: 'ciLog'; id: string }`;
  - `AppState.ciLogs: CiLogTab[]`;
  - `openCiLog`, `closeCiLog` y `explainCiJob`.
- Create: `src/renderer/src/components/gitlab/CiLogView.tsx`
- Modify: `src/renderer/src/components/TabStrip.tsx` y `src/renderer/src/App.tsx` (mostrar la pestaña y su vista), `src/renderer/src/state/layoutReport.ts` (no informar `ciLog`) y el manejo de ⌘W
- Test: `tests/unit/layoutReport.test.ts` y una prueba de store en `tests/unit/` siguiendo las de `store` que ya existan

**Interfaces:**
- Produces:
  - `interface CiLogTab { id: string; projectId: number; jobId: number; title: string; text: string | null; error: string | null }`. `title` es `<job> · <repo>`.
  - `appStore.openCiLog(projectId, jobId, title)`:
    - si ya hay una pestaña de ese job, la activa;
    - si no, crea una con `text: null`, la activa y pide `jobLog`.
  - `appStore.closeCiLog(id)`.
  - `appStore.explainCiJob(projectId, jobId, label)`:
    - usa el mismo `explain` del estado, con `consoleId` = la consola activa y `commandLine` = `label` (por ejemplo `test-unit · api-cambios !34`);
    - llama a `window.termia.gitlab.explainJob` y sigue igual que `explainLast` con los eventos.
- `CiLogView`:
  - CodeMirror con `EditorState.readOnly.of(true)`, `EditorView.editable.of(false)`, el tema de `src/renderer/src/editor/theme.ts`, números de línea y `search` (⌘F);
  - el cursor va al final al cargar;
  - mientras carga dice «Bajando el log…», y si falla muestra el error;
  - arriba, una línea «Solo el final del log · Abrir en GitLab».
- La pestaña lleva un ícono de log y su `title`. ⌘W la cierra, y no se guarda en `consolas.json`.

- [ ] **Step 1: Escribir las pruebas que fallan:**
  - `layoutReport ignora las pestañas ciLog`;
  - `openCiLog no duplica la pestaña de un mismo job`;
  - `closeCiLog activa la pestaña vecina`.
- [ ] **Step 2: Correr y ver que fallan.** Debe dar FAIL.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Correr y ver que pasan.** Correr `npm test` y `npm run typecheck`: deben quedar sin errores.
- [ ] **Step 5: Commit**: `git commit -m "feat: el log de un job en una pestaña de solo lectura y Explicar con Claude"`.

### Task 8: La barra de estado, el ajuste y el clic del aviso

**Files:**
- Modify: `src/renderer/src/components/StatusBar.tsx`, `src/renderer/src/components/statusBarFormat.ts`
- Modify: `src/renderer/src/components/settings/SettingsView.tsx` (sección «GitLab»: «Avisar cuando termina un pipeline»)
- Modify: `src/renderer/src/App.tsx` o `store.ts`, para atender `onRevealPipeline`: abre la barra lateral en `gitlab` y despliega ese pipeline
- Modify: `src/renderer/src/styles.css`
- Test: `tests/unit/statusBarFormat.test.ts`

**Interfaces:**
- Consumes: `useGitlabActivity` (Task 6).
- Produces:
  - `gitlabBranchSummary(groups: GitlabConsoleGroup[], consoleId: string | null): { glyph: string; tone: string; mr: string | null; title: string; project: string } | null`.
    - Toma el repo `origin: 'folder'` del grupo que contiene a la consola, y devuelve `null` si no hay grupo, repo ni `branchPipeline`.
    - `mr` es `!<iid>` o `null`.
    - `title` dice, por ejemplo, `Pipeline de main: pasó hace 6 min`.
  - En la barra:
    - va después de la rama, con `data-testid="statusbar-gitlab"`;
    - un clic abre la vista GitLab;
    - tiene la clase que lo esconde antes que la rama en ventanas angostas, como los atajos del editor.
  - **El aviso al hacer clic:** el estado guarda `revealPipeline: { projectId, pipelineId } | null`, y `PipelineRow` se despliega solo si coincide.

- [ ] **Step 1: Escribir las pruebas que fallan:**
  - `gitlabBranchSummary usa el repo de la carpeta de la consola`;
  - `es null sin grupo o sin pipeline de la rama`;
  - `lleva el MR de la rama`.
- [ ] **Step 2: Correr y ver que fallan.** Debe dar FAIL.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Correr y ver que pasan.** Correr `npm test` y `npm run typecheck`: deben quedar sin errores.
- [ ] **Step 5: Commit**: `git commit -m "feat: el pipeline de la rama en la barra de estado y el ajuste de avisos de pipelines"`.

### Task 9: De punta a punta y el README

**Files:**
- Modify: `tests/e2e/gitlab.spec.ts` (el GitLab falso suma los endpoints nuevos; las pruebas de la lista vieja de MRs se reemplazan)
- Modify: `README.md` (sección GitLab)

**Interfaces:**
- El GitLab falso atiende:
  - `/api/v4/user` y `/api/v4/projects/:id`;
  - `/projects/:id/merge_requests` (abiertos y aceptados) y `/merge_requests/:iid/pipelines`;
  - `/projects/:id/pipelines` (con `username` y `ref`), `/pipelines/:pid`, `/pipelines/:pid/jobs` y `/pipelines/:pid/bridges`;
  - `/projects/:id/jobs/:jid/trace` (un log que incluye `glpat-prueba-e2e-1234567890`) y `/api/graphql`.

  Los estados de los pipelines se pueden cambiar durante la prueba.
- La carpeta de la consola es un repo temporal con `git init` y `remote origin git@gitlab.com:grupo/api-pagos.git`.

- [ ] **Step 1: Escribir las pruebas que fallan:**
  - `muestra el repo de la carpeta de la consola con su MR y su pipeline`;
  - `Ver log abre una pestaña de solo lectura sin el token`: el texto de la pestaña no contiene `glpat-prueba-e2e`;
  - `un repo que tocó Claude aparece en el grupo`: un `claude` falso, como el de `restore.spec.ts`, escribe `~/.claude/sessions/<pid>.json` y una conversación con `mcp__gitlab__list_pipelines {project_id: '2'}`, en un HOME temporal;
  - `la × de un repo de Claude lo oculta y no vuelve`;
  - `la barra de estado muestra el pipeline de la rama`;
  - `un pipeline que termina dispara el aviso una vez`: se lee con el `show` de avisos de prueba, igual que en las pruebas de avisos de Claude;
  - `sin consolas en repos de GitLab muestra el estado vacío`.
- [ ] **Step 2: Correr y ver que fallan:** `npm run build && npx playwright test tests/e2e/gitlab.spec.ts`. Avisarle antes al usuario: roba el foco. Debe dar FAIL.
- [ ] **Step 3: Ajustar lo que haga falta** hasta que pasen.
- [ ] **Step 4: Actualizar el README:**
  - reemplazar el párrafo de «tus merge requests abiertos» por la sección nueva: qué se ve, cómo se ligan los repos (incluido que se lee la conversación de Claude en local y no sale de la Mac) y el aviso;
  - la barra de estado;
  - el ajuste en Configuración.
- [ ] **Step 5: Correr todo:** `npm run typecheck && npm test && npm run test:integration && npm run test:e2e`. Todo debe quedar en verde, y una e2e que falle se repite sola antes de buscar causa: `restore.spec.ts` y el borde de la barra lateral tienen fallas raras conocidas. Correr el grep de nombres prohibidos de `docs/privado/2026-11-22-funciones-registro.md` sobre todo el árbol, incluidos los archivos nuevos ya agregados con `git add`: debe salir vacío.
- [ ] **Step 6: Commit**: `git commit -m "test: GitLab en tus consolas de punta a punta; README"`.
