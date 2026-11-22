# Funciones pendientes: plan de implementación

> **Para agentes:** SUB-SKILL REQUERIDA: usar superpowers:subagent-driven-development (recomendado) o superpowers:executing-plans para implementar este plan tarea por tarea. Los pasos usan casillas (`- [ ]`) para el seguimiento.

**Objetivo:** construir las seis funciones pendientes de TermIA (git por consola, explicar el último error, sesiones de Claude Code, Sistema con barra de menú, Puertos, MRs y pipelines) y la vista Consolas abiertas.

**Arquitectura:** el proceso principal es dueño de todo programa externo: lo lanza un único `runCommand`, con tiempo límite y PATH de la shell de login. Cada función tiene un servicio en `src/main/<área>/`, parsers puros probados con unitarias, un canal IPC validado y una vista en React que lee del store. Lo personal se configura en `config.json`, en la carpeta de datos.

**Stack:** Electron, TypeScript, React 19, xterm.js 6, node-pty, Vitest y Playwright. Sin dependencias nuevas.

**Spec:** `docs/superpowers/specs/2026-11-22-funciones-pendientes-design.md`. Leerlo antes de cada tarea: ahí están los valores exactos (tiempos límite, textos, formatos).

## Restricciones globales

- Toda la interfaz, los comentarios y los mensajes de commit van en español, con ortografía completa (tildes, eñes, ¿?).
- El repo es público. Ni el código, ni las pruebas, ni los documentos fuera de `docs/privado/` pueden nombrar empresas, herramientas personales del usuario (su monitor, su script del router), modelos de router, IPs que no sean de loopback, rutas personales ni tokens.
- Sin dependencias npm nuevas.
- Ningún programa externo se lanza por una shell. Todos pasan por `runCommand` (Tarea 1), con un tiempo límite.
- Las pruebas nunca ejecutan el `claude` real, `gh`, el router, GitLab ni un ítem real del Llavero. Usan falsos, a los que se llega con variables `TERMIA_*` que solo valen si `testHooksAllowed(...)` es verdadero.
- Todo texto que venga de afuera y llegue a la interfaz pasa por `cleanText` (Tarea 1).
- Nada se manda a GitHub: ni `git push`, ni PRs, ni releases.
- Al terminar cada tarea: `npm run typecheck` y `npm test` en verde, más las pruebas de integración o de punta a punta de la tarea.
- Cada commit termina con la línea `Claude-Session: https://claude.ai/code/session_01Lq6JSGJeaQQwMXDVnXYPSz`.
- Hay que seguir el estilo actual: clases con dependencias inyectadas (como `ProjectResolver`), parsers puros, `handleChannel` y `onChannel` de `ipc.ts`, validadores en `validate.ts`, `useAppState` y `appStore` en la interfaz, y las variables CSS de `styles.css`.

## Foco de la revisión

Son los casos que la spec implica y que ninguna prueba cubre por sí sola. Cada uno tiene su prueba en la tarea que es dueña del código:

1. **Un repo enorme donde `git status` siempre vence el tiempo límite.** No debe relanzarse cada 5 s: tras vencer, esa raíz queda 60 s con el resultado parcial guardado (Tarea 3).
2. **Una sesión `.jsonl` que se está escribiendo**, con la última línea cortada a la mitad. La línea rota se ignora y la sesión se lista igual (Tarea 8).
3. **Un comando de `config.json` cuyo ejecutable no existe**, o `gh` y `claude` que no están instalados. Debe salir un mensaje claro ("No encontré «x» en el PATH"), sin caerse ni quedar trabajando para siempre (Tareas 2, 5, 10, 12 y 14).
4. **Cerrar la app mientras corre una explicación o la acción de un servicio.** Al salir se matan esos procesos y el `caffeinate` propio (Tareas 5 y 10).
5. **Una salida enorme o con secuencias ANSI y binario** antes de "Explicar". El texto enviado se limpia de caracteres de control y no pasa del tope (Tareas 5 y 6).

---

## Contratos compartidos

Estos tipos los usan varias tareas. Cada uno lo crea la tarea indicada, con estos nombres exactos.

```ts
// src/shared/git.ts (Tarea 3)
export type GitOperation = 'rebase' | 'merge' | 'cherry-pick' | 'revert' | 'bisect'
export interface GitInfo {
  root: string
  branch: string | null        // null en un commit suelto (detached)
  commit: string | null        // oid corto, 7 caracteres
  upstream: string | null
  ahead: number
  behind: number
  staged: number
  unstaged: number
  untracked: number
  conflicts: number
  operation: GitOperation | null
  step: { current: number; total: number } | null
  partial: boolean             // venció el tiempo: solo se conoce la rama
}

// src/shared/explain.ts (Tarea 5)
export interface ExplainRequest { commandLine: string; exitCode: number; cwd: string | null; output: string }
export type ExplainEvent =
  | { requestId: string; kind: 'done'; text: string }
  | { requestId: string; kind: 'error'; message: string }

// src/shared/sessions.ts (Tarea 8)
export interface ClaudeSession {
  id: string                   // UUID, el nombre del archivo
  title: string                // ai-title, si no last-prompt, si no 'Sesión sin título'
  cwd: string | null
  branch: string | null
  updatedAt: number            // mtime en ms
}

// src/shared/system.ts (Tarea 10)
export interface AwakeHolder {
  pid: number
  process: string
  kinds: string[]              // p. ej. ['PreventUserIdleSystemSleep']
  since: string | null         // como lo imprime pmset: '00:10:00'
  parent: string | null        // nombre del proceso padre
  orphan: boolean              // su padre es launchd (PID 1)
  own: boolean                 // es el caffeinate de TermIA
}
export type ServiceState = 'on' | 'off' | 'unknown'
export interface ServiceStatus {
  index: number
  name: string
  state: ServiceState
  busy: boolean
  lastError: string | null
  detail: string | null
  canStart: boolean
  canStop: boolean
  canDetail: boolean
}
export type ServiceAction = 'start' | 'stop' | 'detail'
export interface SystemSnapshot { awake: boolean; holders: AwakeHolder[]; services: ServiceStatus[]; configError: string | null }

// src/shared/ports.ts (Tarea 12)
export type Exposure = 'all' | 'local' | 'address'
export interface ListeningPort { port: number; pid: number; process: string; addresses: string[]; exposure: Exposure; consoleId: string | null }
export interface RouterRule {
  active: boolean
  proto: string
  external: string             // '8080' o '8000:8010'
  target: string               // 'ip:puerto'
  name: string
  protected: boolean
  externalPort: number | null  // solo si external es un único puerto
}
export interface RouterResult { ok: boolean; rules: RouterRule[] | null; other: string[]; output: string; error: string | null }

// src/shared/forge.ts (Tarea 14)
export type ForgeKind = 'github' | 'gitlab'
export type PipelineState = 'success' | 'failed' | 'running' | 'pending' | 'canceled' | 'skipped' | 'manual' | 'other'
export interface ForgeJob { name: string; stage: string | null; reason: string | null; url: string | null }
export interface ForgePipeline { state: PipelineState; url: string | null; ref: string; updatedAt: string | null; failedJobs: ForgeJob[]; yamlErrors: string | null }
export interface ForgeRequest {
  number: number
  title: string
  author: string | null
  branch: string
  draft: boolean
  approved: boolean | null
  url: string
  updatedAt: string | null
  pipeline: PipelineState | null
}
export type ForgeOverview =
  | { status: 'ok'; kind: ForgeKind; repo: string; host: string; branch: string | null; current: ForgeRequest | null; pipeline: ForgePipeline | null; open: ForgeRequest[] }
  | { status: 'no-remote' | 'unsupported'; message: string }
  | { status: 'needs-auth'; kind: ForgeKind; message: string }
  | { status: 'error'; kind: ForgeKind | null; message: string }
```

Las nuevas entradas de `window.termia` (`src/shared/api.ts`) son estas. Cada tarea agrega las suyas al preload:

```ts
git: { status(cwd: string): Promise<GitInfo | null> }                                     // Tarea 3
explain: { start(r: ExplainRequest): Promise<string>; cancel(requestId: string): void;
           onEvent(cb: (e: ExplainEvent) => void): Unsubscribe }                          // Tarea 5
sessions: { list(root: string | null): Promise<ClaudeSession[]> }                         // Tarea 8
system: { snapshot(): Promise<SystemSnapshot>; setAwake(on: boolean): Promise<SystemSnapshot>;
          terminate(pid: number): Promise<SystemSnapshot>;
          service(index: number, action: ServiceAction): Promise<SystemSnapshot>;
          onChange(cb: (s: SystemSnapshot) => void): Unsubscribe }                        // Tarea 10
ports: { list(): Promise<ListeningPort[]>; kill(pid: number): Promise<void>;
         routerConfigured(): Promise<boolean>; routerList(): Promise<RouterResult>;
         routerOpen(port: number): Promise<RouterResult>; routerClose(port: number): Promise<RouterResult> } // Tarea 12
forge: { overview(root: string, branch: string | null): Promise<ForgeOverview> }          // Tarea 14
app.copyText(text: string): void                                                          // Tarea 6 (clipboard del proceso principal)
```

---

### Tarea 1: ejecutar programas externos, PATH de login y limpieza de texto

**Archivos:**
- Crear: `src/main/exec/run.ts`, `src/main/exec/toolEnv.ts`, `src/main/testOverrides.ts` y `src/shared/sanitize.ts`.
- Pruebas: `tests/unit/sanitize.test.ts`, `tests/unit/toolEnv.test.ts`, `tests/unit/testOverrides.test.ts` y `tests/integration/run.test.ts`.

**Interfaces:**
- Produce:
  - `runCommand(file: string, args: string[], o: RunOptions): Promise<RunResult>`, con `RunOptions = { cwd?: string; env?: Record<string, string>; timeoutMs: number; input?: string; maxOutput?: number; signal?: AbortSignal }` y `RunResult = { code: number | null; stdout: string; stderr: string; timedOut: boolean; canceled: boolean; error: string | null }`.
  - `createToolEnv(o: { shell: string; baseEnv: NodeJS.ProcessEnv; home: string; run?: typeof runCommand }): ToolEnv`, con `ToolEnv = { env(): Promise<Record<string, string>>; which(name: string): Promise<string | null>; resolve(spec: string[]): Promise<{ file: string; args: string[] } | { error: string }> }`.
  - `parseMarkedPath(stdout: string): string | null`.
  - `cleanText(s: unknown, max: number): string`.
  - `testOverrides(env: NodeJS.ProcessEnv, allowed: boolean): TestOverrides`, con `TestOverrides = { claudeBin?: string; ghBin?: string; securityBin?: string; gitlabApiBase?: string }`. Lee `TERMIA_CLAUDE_BIN`, `TERMIA_GH_BIN`, `TERMIA_SECURITY_BIN` y `TERMIA_GITLAB_API`; si `allowed` es falso, devuelve `{}`.

- [ ] **Paso 1: escribir las pruebas que fallan**
  - `cleanText`:
    - saca los caracteres de control C0 y C1, salvo `\n` y `\t`;
    - saca las secuencias ANSI completas (`\x1b[31mrojo\x1b[0m` → `rojo`);
    - corta en `max` caracteres (por puntos de código, sin partir un emoji) y agrega `…`;
    - si no es string, devuelve `''`.
  - `parseMarkedPath('ruido\n__TERMIA_PATH__/a:/b__TERMIA_PATH__\n')` devuelve `'/a:/b'`; sin marcas devuelve `null`.
  - `createToolEnv` con un `run` falso:
    - `env()` llama a `run` una sola vez aunque se llame dos veces, con `[shell, ['-l', '-i', '-c', 'printf "\\n__TERMIA_PATH__%s__TERMIA_PATH__\\n" "$PATH"']]` y `timeoutMs: 5000`;
    - el env resultante no tiene `ELECTRON_RUN_AS_NODE`, `TERMIA_X`, `CLAUDECODE` ni `CLAUDE_CODE_X`, porque reusa `childBaseEnv`;
    - si `run` falla, PATH es el del proceso más `/opt/homebrew/bin:/usr/local/bin:<home>/.local/bin`;
    - `resolve(['nope'])` con un `which` que no encuentra devuelve `{ error: 'No encontré «nope» en el PATH' }`;
    - `resolve(['/bin/echo', 'x'])` devuelve `{ file: '/bin/echo', args: ['x'] }` si el archivo es ejecutable.
  - `testOverrides({ TERMIA_CLAUDE_BIN: '/x' }, false)` devuelve `{}`; con `true` devuelve `{ claudeBin: '/x' }`.
  - Integración, en `run.test.ts`:
    - `runCommand('/bin/echo', ['hola'], { timeoutMs: 2000 })` devuelve `code 0` y `stdout 'hola\n'`;
    - pasa `input` por la entrada estándar (`/bin/cat`);
    - vence con `/bin/sleep 10` y `timeoutMs: 200`: `timedOut true` en menos de 1,5 s;
    - **mata el grupo**: `/bin/sh -c 'sleep 30 & echo $!; wait'` con `timeoutMs: 300`. Después, `process.kill(pidDelHijo, 0)` lanza un error, porque el nieto también murió;
    - `maxOutput: 10` corta `stdout` a 10 bytes;
    - `signal` abortado devuelve `canceled true`;
    - un ejecutable inexistente devuelve `error` sin lanzar.

- [ ] **Paso 2:** `npm test -- sanitize toolEnv testOverrides` y `npm run test:integration -- run` fallan porque no existen los módulos.

- [ ] **Paso 3: implementar**
  - `runCommand` usa `spawn` de `node:child_process` con `detached: true`, `stdio: 'pipe'` y `shell: false`. Al vencer o cancelar, `process.kill(-child.pid, 'SIGKILL')` dentro de try/catch. Nunca rechaza la promesa.
  - `which` recorre el PATH de `env()` y prueba con `fs.access(X_OK)`. Los nombres con `/` se toman tal cual.
  - `cleanText` va en `shared`, porque también lo usa la interfaz.

- [ ] **Paso 4:** las mismas pruebas pasan. También `npm run typecheck`.

- [ ] **Paso 5: commit** `feat: ejecución de programas externos con tiempo límite y PATH de login`.

### Tarea 2: `config.json` local

**Archivos:**
- Crear: `src/main/config/localConfig.ts`.
- Prueba: `tests/unit/localConfig.test.ts`.

**Interfaces:**
- Consume: nada.
- Produce:
  - `type CommandSpec = string[]`;
  - `interface ServiceConfig { name: string; status: CommandSpec | null; start: CommandSpec | null; stop: CommandSpec | null; detail: CommandSpec | null }`;
  - `interface PortForwardConfig { list: CommandSpec; open: CommandSpec; close: CommandSpec }`;
  - `interface LocalConfig { services: ServiceConfig[]; portForward: PortForwardConfig | null; gitlab: { secret: string; hosts: string[] } }`;
  - `const EMPTY_CONFIG: LocalConfig`, con `gitlab.secret` igual a `'gitlab'` y `hosts` igual a `[]`;
  - `parseLocalConfig(raw: unknown): { config: LocalConfig; error: string | null }`;
  - `loadLocalConfig(dir: string): Promise<{ config: LocalConfig; error: string | null }>`, que lee `<dir>/config.json`;
  - `fillPort(cmd: CommandSpec, port: number): CommandSpec`.

- [ ] **Paso 1: escribir las pruebas que fallan**
  - El JSON de ejemplo de la spec se convierte en los nombres internos. `servicios[].nombre/estado/encender/apagar/detalle` pasan a `services[].name/status/start/stop/detail`, `puertos.reenvio.listar/abrir/cerrar` pasa a `portForward.list/open/close` y `gitlab.secreto` pasa a `gitlab.secret`.
  - Si el archivo no existe, `loadLocalConfig` devuelve `{ config: EMPTY_CONFIG, error: null }`.
  - Un JSON roto devuelve `EMPTY_CONFIG` con `error: 'config.json no es un JSON válido'`.
  - Estos servicios se descartan uno a uno, con un mensaje en `error` que nombra el índice:
    - uno con `nombre` vacío o de más de 60 caracteres;
    - un comando que no es una lista de strings;
    - una lista vacía;
    - más de 32 argumentos;
    - un argumento de más de 1000 caracteres;
    - un carácter de control.
  - Hay como mucho 10 servicios: los demás se ignoran, con aviso.
  - En `reenvio`, `{puerto}` solo se admite como argumento completo, y `abrir` y `cerrar` deben contenerlo. Si falta, `portForward` queda en `null` con error.
  - `gitlab.secreto` debe cumplir `/^[a-z0-9][a-z0-9._-]{0,63}$/`, la misma regla que los nombres de `termia-secreto`, y `hosts` debe ser una lista de nombres de host.
  - `fillPort(['x', 'open', '{puerto}'], 8080)` devuelve `['x', 'open', '8080']`. Con 0 o 70000 lanza `InvalidInputError`.

- [ ] **Paso 2:** `npm test -- localConfig` falla.

- [ ] **Paso 3:** implementar. Para leer el archivo, usar `readJsonFile` de `src/main/store/jsonFile.ts` si su firma sirve; si no, `fs.promises.readFile`.

- [ ] **Paso 4:** `npm test -- localConfig` pasa.

- [ ] **Paso 5: commit** `feat: configuración local para servicios, reenvío de puertos y GitLab`.

### Tarea 3: estado de git en el proceso principal

**Archivos:**
- Crear: `src/shared/git.ts`, `src/main/git/parseStatus.ts` y `src/main/git/GitStatusReader.ts`.
- Modificar: `src/main/ipc.ts` (`registerGitIpc`), `src/main/index.ts`, `src/shared/api.ts` y `src/preload/index.ts`.
- Pruebas: `tests/unit/parseStatus.test.ts`, `tests/unit/GitStatusReader.test.ts` y `tests/integration/git.test.ts`.

**Interfaces:**
- Consume: `runCommand` y `RunResult` (Tarea 1).
- Produce:
  - `GitInfo` y `GitOperation`, en `src/shared/git.ts`;
  - `parsePorcelainV2(stdout: string): Omit<GitInfo, 'root' | 'operation' | 'step' | 'partial'>`;
  - `class GitStatusReader { constructor(d: { run: typeof runCommand; env: () => Promise<Record<string, string>>; now?: () => number; exists?: (p: string) => Promise<boolean>; readText?: (p: string) => Promise<string | null> }); read(cwd: string): Promise<GitInfo | null> }`;
  - el canal `git:status` (`handleChannel` con `asAbsolutePath`);
  - `window.termia.git.status`.

- [ ] **Paso 1: escribir las pruebas que fallan**
  - `parsePorcelainV2`:
    - con `# branch.oid 1234567890abcdef`, `# branch.head main`, `# branch.upstream origin/main` y `# branch.ab +39 -2` da `branch 'main'`, `commit '1234567'`, `upstream 'origin/main'`, `ahead 39` y `behind 2`;
    - cuenta con `1 M. …` como preparado, `1 .M …` como sin preparar y `1 MM …` como los dos; `2 R. …` como preparado, `u UU …` como conflicto y `? archivo` como sin seguimiento;
    - `# branch.head (detached)` da `branch null`;
    - sin la línea `branch.ab` da `ahead 0`, `behind 0` y `upstream null`.
  - `GitStatusReader`, con un `run` falso:
    - corre `git` con exactamente `['--no-optional-locks', '-c', 'core.fsmonitor=false', '-c', 'core.untrackedCache=false', '-C', cwd, 'status', '--porcelain=v2', '--branch']` y `timeoutMs: 3000`;
    - antes corre `git -C cwd rev-parse --show-toplevel --absolute-git-dir`, con un tiempo límite de 1500. Si falla (no es un repo), `read` devuelve `null`;
    - dos `read` de la misma raíz en menos de 1 s corren `status` una sola vez;
    - **Foco 1:** si `status` vence el tiempo, devuelve `partial: true` con la rama de `git rev-parse --abbrev-ref HEAD`. Durante los 60 s siguientes, cualquier `read` de esa raíz devuelve ese parcial sin volver a correr `status`. Probarlo con `now` falso;
    - la operación se deduce de los archivos de la carpeta git: `rebase-merge/` (paso de `msgnum` y total de `end`), `rebase-apply/` (`next` y `last`), `MERGE_HEAD`, `CHERRY_PICK_HEAD`, `REVERT_HEAD` y `BISECT_LOG`.
  - Integración, contra repos temporales reales creados con `git init`:
    - un repo limpio con un commit;
    - un archivo sin seguimiento y otro modificado y preparado;
    - un commit suelto (`git checkout --detach`);
    - un rebase en curso con conflicto: `operation 'rebase'` y `conflicts 1`;
    - una carpeta que no es repo da `null`;
    - **fsmonitor:** un repo con `git config core.fsmonitor "/bin/sh -c 'touch <tmp>/pwned'"` no crea `pwned` después de `read`.

- [ ] **Paso 2:** `npm test -- parseStatus GitStatusReader` y `npm run test:integration -- git` fallan.

- [ ] **Paso 3:** implementar y conectar en `index.ts`. `env` sale de `createToolEnv(...).env`. Se crea un único `ToolEnv` en `index.ts`, que reciben todos los servicios de las tareas siguientes.

- [ ] **Paso 4:** pasan las pruebas, además de `npm run typecheck`.

- [ ] **Paso 5: commit** `feat: estado de git por carpeta en el proceso principal`.

### Tarea 4: barra de estado y git en la interfaz

**Archivos:**
- Crear: `src/renderer/src/components/StatusBar.tsx` y `src/renderer/src/state/gitPolling.ts`.
- Modificar:
  - `src/renderer/src/state/consoleState.ts`: los campos `git: GitInfo | null` y `lastCommand: { commandLine: string | null; exitCode: number; durationMs: number | null } | null`, y el evento `{ type: 'git'; git: GitInfo | null }`. `commandEnd` pasa a llevar `at: number`;
  - `src/renderer/src/terminal/integration.ts`, para mandar `at` en `commandEnd`;
  - `src/renderer/src/state/store.ts`, `src/renderer/src/App.tsx`, `src/renderer/src/components/TabStrip.tsx` y `src/renderer/src/styles.css`.
- Pruebas: `tests/unit/consoleState.test.ts` y `tests/unit/store.test.ts` (ampliar), `tests/unit/statusBarFormat.test.ts` y `tests/e2e/git.spec.ts`.

**Interfaces:**
- Consume: `GitInfo` y `window.termia.git.status` (Tarea 3).
- Produce:
  - `formatGitSummary(g: GitInfo): { branch: string; changes: number; changesTitle: string; aheadBehind: string | null; aheadBehindTitle: string | null; operation: string | null; conflicts: string | null }`, exportado de `src/renderer/src/components/StatusBar.tsx` o de un `statusBarFormat.ts` al lado;
  - `shortenHome(path: string, home: string): string`;
  - `appStore.refreshGit(id: ConsoleId): Promise<void>`;
  - `ConsoleState.lastCommand`, que usa la Tarea 6.

- [ ] **Paso 1: escribir las pruebas que fallan**
  - `consoleReducer`:
    - `commandEnd` con `at` guarda `lastCommand` con la `commandLine` de ese momento y `durationMs = at - commandStartedAt`;
    - `promptStart` no borra `lastCommand`;
    - el evento `git` reemplaza `git`;
    - `cwd` hacia una carpeta fuera de la raíz de `git.root` pone `git: null`.
  - `formatGitSummary`:
    - para el ejemplo de la spec (`main`, 3 cambios, ↑39) da `branch '⎇ main'`, `changes 3`, `changesTitle '1 preparado, 1 sin preparar, 1 sin seguimiento'` (singular y plural correctos) y `aheadBehind '↑39'`;
    - con `upstream null` da `aheadBehind null` y `aheadBehindTitle 'sin remota'`;
    - en un commit suelto da `branch '⎇ HEAD 1234567'`;
    - en un rebase con `step {2, 5}` da `operation 'REBASE 2/5'`;
    - con conflictos da `conflicts '⚠ 1 conflicto'`;
    - con `partial` agrega `' (incompleto)'` a `changesTitle`.
  - `shortenHome('/h/u/x', '/h/u')` da `'~/x'`.
  - Store, con `window.termia` falso: al recibir `project` con `inRepo: true` llama a `git.status` y despacha `git`. Si ya hay una consulta en curso para esa consola, no lanza otra.
  - E2E en `git.spec.ts`, con un repo temporal dentro del `home` de la prueba, creado en `prepare` con `git init`, un commit y un archivo nuevo:
    - `cd` al repo hace que `[data-testid="statusbar-git"]` contenga `⎇ main` y `[data-testid="statusbar-changes"]` contenga `1`;
    - después de `git add -A && git commit -qm x` en la consola, los cambios desaparecen;
    - `false` muestra `[data-testid="statusbar-last"]` con `✗ 1`;
    - el `title` de la pestaña contiene `⎇ main`.

- [ ] **Paso 2:** las unitarias fallan. Compilar (`npm run build`) y la e2e (`npx playwright test tests/e2e/git.spec.ts`) también fallan.

- [ ] **Paso 3: implementar**
  - **Cuándo se consulta:**
    - en `project` cuando `inRepo`;
    - en `promptStart`;
    - en `activate`, `activateIndex` y `activateRelative`, para la nueva activa;
    - al pasar `windowFocused` a verdadero.
  - **Sondeo:** `gitPolling.ts` sondea cada 5 s la consola activa si la ventana tiene el foco y la consola tiene un proyecto `inRepo`.
  - **Barra de estado:** `<footer className="statusbar" data-testid="statusbar">` bajo `.terminals`, dentro de `.main`. Muestra rama, cambios, adelante y atrás, operación y conflictos, carpeta (`shortenHome`) y, a la derecha, el último comando. `✓ 0,8 s` usa `formatDuration`, y el fallo se ve como `✗ <código>`. El botón "Explicar" lo agrega la Tarea 6.
  - **Estilo:** 22 px de alto, `--bg-chrome`, `--text-2`, la fuente de la interfaz en 11,5 px y los números en `--font-mono`. Los cambios usan `--claude`, el fallo `--fail` y el éxito `--ok`.
  - **Pestaña:** su `title` pasa a ser `${name.full} · ⎇ ${rama}` cuando hay git.

- [ ] **Paso 4:** las unitarias pasan, y la e2e de git también, después de `npm run build`.

- [ ] **Paso 5: commit** `feat: barra de estado con la rama y el estado de git de la consola`.

### Tarea 5: Claude explica el error, en el proceso principal

**Archivos:**
- Crear: `src/shared/explain.ts`, `src/shared/redact.ts` y `src/main/claude/ClaudeExplainer.ts`.
- Modificar: `src/main/ipc.ts` (`registerExplainIpc`), `src/main/validate.ts` (`asExplainRequest`), `src/main/index.ts`, `src/shared/api.ts` y `src/preload/index.ts`.
- Pruebas: `tests/unit/redact.test.ts`, `tests/unit/ClaudeExplainer.test.ts` y `tests/unit/validate.test.ts` (ampliar).

**Interfaces:**
- Consume: `runCommand`, `ToolEnv` y `TestOverrides.claudeBin` (Tarea 1), y `cleanText`.
- Produce:
  - `redactSecrets(text: string): string`;
  - `buildExplainPrompt(r: ExplainRequest): string`;
  - `CLAUDE_EXPLAIN_ARGS: readonly string[]`;
  - `class ClaudeExplainer { constructor(d: { run: typeof runCommand; tools: ToolEnv; claudeBin?: string; workDir: string; emit: (e: ExplainEvent) => void; newId?: () => string }); start(r: ExplainRequest): Promise<string>; cancel(id: string): void; disposeAll(): void }`;
  - los canales `explain:start` (handle), `explain:cancel` (on) y el evento `explain:event`.

- [ ] **Paso 1: escribir las pruebas que fallan**
  - `redactSecrets` reemplaza por `[oculto]` cada uno de estos valores, dejando la clave o el prefijo de contexto legible:
    - `glpat-abcdefghijklmnopqrst`;
    - `ghp_` más 36 caracteres y `github_pat_11ABC…`;
    - `sk-ant-api03-xxxx`;
    - `sk-` más 40 caracteres;
    - `AKIAIOSFODNN7EXAMPLE`;
    - `xoxb-123-456-abc`;
    - un bloque `-----BEGIN OPENSSH PRIVATE KEY----- … -----END OPENSSH PRIVATE KEY-----`;
    - `Authorization: Bearer abc.def`;
    - `token=abc123`, `password: hunter2` y `SECRET="x y"`.
  - `redactSecrets` no toca `git commit -m "fix token parsing"` (la palabra sin valor).
  - `buildExplainPrompt`:
    - incluye la línea de comando, el código de salida, la carpeta y la salida;
    - pasa por `redactSecrets` tanto la línea de comando como la salida;
    - pide "en español, en texto plano, en menos de 12 líneas";
    - **Foco 5:** una salida de 50 000 caracteres con `\x1b[31m` y `\x00` queda en el prompt sin caracteres de control y con 12 000 caracteres como mucho, las del final.
  - `ClaudeExplainer`, con `run` y `tools` falsos:
    - corre el `claude` que encuentra `tools.which('claude')` con exactamente `['-p', '--output-format', 'text', '--no-session-persistence', '--tools', '', '--strict-mcp-config', '--setting-sources', 'project']`, `cwd: workDir`, `input` igual al prompt y `timeoutMs: 120000`;
    - si hay `claudeBin`, usa ese;
    - emite `done` con `cleanText(stdout, 8000)` si el código es 0;
    - emite `error` con `'Claude tardó más de 2 minutos'` si vence el tiempo, con las primeras líneas de stderr si sale distinto de 0, y con `'No encontré «claude» en el PATH'` si no lo encuentra;
    - un segundo `start` mientras hay uno en curso cancela el anterior, que no emite nada;
    - `cancel(id)` aborta y no emite;
    - **Foco 4:** `disposeAll()` aborta los que estén en curso.
  - `asExplainRequest` rechaza un `exitCode` que no sea entero, un `commandLine` de más de 4000 caracteres, un `output` de más de 20 000 y un `cwd` que no sea ruta absoluta ni `null`.

- [ ] **Paso 2:** `npm test -- redact ClaudeExplainer validate` falla.

- [ ] **Paso 3: implementar**
  - `workDir` es `<userData>/explicar`, creado con `mkdir -p` al arrancar.
  - En `index.ts`, `app.on('will-quit', () => explainer.disposeAll())`.

- [ ] **Paso 4:** las pruebas pasan.

- [ ] **Paso 5: commit** `feat: explicar el último error con Claude Code, sin herramientas ni sesión guardada`.

### Tarea 6: "Explicar" en la interfaz

**Archivos:**
- Crear: `src/renderer/src/terminal/commandOutput.ts` y `src/renderer/src/components/ExplainPanel.tsx`.
- Modificar:
  - `src/renderer/src/terminal/integration.ts`: marcadores en `C` y `D`, y guardar la salida;
  - `src/renderer/src/state/store.ts`: el campo `explain` en `AppState` y las acciones `explainLast(id)`, `closeExplain()` y `cancelExplain()`;
  - `src/renderer/src/components/StatusBar.tsx`: el botón;
  - `src/shared/types.ts`: `MenuAction` `{ type: 'explainError' }`;
  - `src/main/menu.ts`: el ítem `explain-error`, "Explicar el último error", con `CmdOrCtrl+Shift+E` en el menú Consola;
  - `src/renderer/src/App.tsx`;
  - `src/main/ipc.ts`, `src/shared/api.ts` y `src/preload/index.ts`: `app.copyText`, con `clipboard.writeText` y un tope de 100 000 caracteres;
  - `src/renderer/src/styles.css`.
- Pruebas: `tests/unit/commandOutput.test.ts`, `tests/unit/store.test.ts` (ampliar), `tests/e2e/explain.spec.ts` y `tests/e2e/fixtures/fake-claude.sh`.

**Interfaces:**
- Consume: `window.termia.explain` (Tarea 5) y `ConsoleState.lastCommand` (Tarea 4).
- Produce:
  - `readCommandOutput(buffer: BufferLike, startLine: number, endLine: number, maxLines = 200, maxChars = 12000): string`, donde `BufferLike = { length: number; getLine(i: number): { isWrapped: boolean; translateToString(trim: boolean): string } | undefined }`;
  - `setLastOutput(id: ConsoleId, text: string | null): void`, `getLastOutput(id: ConsoleId): string | null` y `dropLastOutput(id: ConsoleId): void`, guardados en un `Map` fuera de React;
  - `canExplain(c: ConsoleState): boolean`: verdadero si `c.phase === 'prompt'`, `c.lastCommand` existe y su `exitCode` no es 0 ni 130.

- [ ] **Paso 1: escribir las pruebas que fallan**
  - `readCommandOutput`:
    - junta las líneas `isWrapped` con la anterior, sin salto;
    - saca las líneas vacías del final;
    - se queda con las últimas `maxLines` y los últimos `maxChars`.
  - `canExplain` es falso con exitCode 0, con 130, con la fase `running` y sin `lastCommand`.
  - Store:
    - `explainLast(id)` llama a `explain.start` con `{ commandLine, exitCode, cwd, output: getLastOutput(id) ?? '' }` y deja `explain.status 'running'`;
    - un evento `done` con ese `requestId` pasa a `'done'` con el texto, y uno con otro `requestId` se ignora;
    - `closeExplain()` cancela si sigue en curso;
    - al cerrar la consola (`removeConsole`) se llama a `dropLastOutput`, y se cierra su panel.
  - E2E en `explain.spec.ts`:
    - `fake-claude.sh` guarda la entrada estándar en `$TERMIA_FAKE_CLAUDE_LOG` e imprime `EXPLICACIÓN FALSA: falta el archivo`;
    - se lanza con `env: { TERMIA_CLAUDE_BIN: <ruta>, TERMIA_FAKE_CLAUDE_LOG: <tmp> }`;
    - en la consola se corre `ls /no/existe/termia; echo glpat-abcdefghijklmnopqrst; false`, de modo que el último comando es todo eso y sale con 1;
    - `[data-testid="statusbar-explain"]` es visible. Un clic muestra `[data-testid="explain-panel"]`, que contiene `EXPLICACIÓN FALSA`;
    - el log contiene `No such file or directory` y `[oculto]`, y no contiene `glpat-abcdefghijklmnopqrst`;
    - Escape cierra el panel;
    - después de `true`, el botón ya no está.

- [ ] **Paso 2:** fallan las unitarias y la e2e.

- [ ] **Paso 3: implementar**
  - **Captura de la salida:**
    - en `C`, `outputStart = term.registerMarker(0)`;
    - en `D`, si `term.buffer.active.type === 'normal'` y el marcador sigue vivo, se lee desde `outputStart.line` hasta `buffer.baseY + buffer.cursorY` y se guarda con `setLastOutput`;
    - si se usó la pantalla alternativa, se guarda `null`.
  - **El panel** se monta sobre la barra de estado de la consola activa, solo si `explain.consoleId === activeId`:
    - lleva el título "Claude explica" y el comando en monoespaciada;
    - muestra el texto con `white-space: pre-wrap`, o "Claude está mirando el error…";
    - tiene los botones Copiar (`app.copyText`), Cancelar (mientras corre) y Cerrar;
    - Escape lo cierra y devuelve el foco a la terminal;
    - el texto se muestra como hijo de texto de React, nunca con `dangerouslySetInnerHTML`.

- [ ] **Paso 4:** pasan las unitarias y `npx playwright test tests/e2e/explain.spec.ts`.

- [ ] **Paso 5: commit** `feat: botón y panel para que Claude explique el último error`.

### Tarea 7: barra de actividad con vistas y la vista Consolas abiertas

**Archivos:**
- Crear: `src/renderer/src/components/Sidebar.tsx` y `src/renderer/src/components/consoles/ConsolesView.tsx`.
- Modificar: `src/renderer/src/components/ActivityBar.tsx`, `src/renderer/src/state/store.ts`, `src/renderer/src/App.tsx` y `src/renderer/src/styles.css`.
- Pruebas: `tests/unit/store.test.ts` (ampliar), `tests/unit/consolesGrouping.test.ts` y `tests/e2e/views.spec.ts`.

**Interfaces:**
- Produce:
  - `type SidebarView = 'consoles' | 'routes' | 'mrs' | 'sessions' | 'ports' | 'system'`, exportado de `store.ts`;
  - `AppState.sidebarView`, que arranca en `'routes'`;
  - `appStore.showView(v: SidebarView): void`: si `v` ya es la vista y la barra está visible, la oculta; si no, la muestra con `v`;
  - `groupConsolesByProject(consoles: ConsoleState[]): { key: string; name: string; root: string | null; consoles: ConsoleState[] }[]`, en orden de primera aparición, con las consolas sin proyecto al final bajo "Sin proyecto";
  - `Sidebar`, que elige la vista. Las tareas 9, 11, 13 y 15 agregan la suya en el `switch`. Mientras tanto, las vistas que faltan muestran "Próximamente".
  - Cada vista va en un `<section data-testid="view-<id>">`.

- [ ] **Paso 1: escribir las pruebas que fallan**
  - `showView('ports')` con la barra visible y la vista Rutas cambia a Puertos y sigue visible. Repetir `showView('ports')` la oculta. Volver a repetirlo la muestra.
  - `toggleSidebar` (⌘B) sigue funcionando igual.
  - `groupConsolesByProject` agrupa dos consolas del mismo `root`, mantiene el orden y deja "Sin proyecto" al final.
  - E2E en `views.spec.ts`:
    - los seis botones de `[data-testid="activity-bar"]` están habilitados;
    - un clic en "Consolas abiertas" muestra `[data-testid="view-consoles"]` con una fila por consola;
    - abrir una segunda consola (⌘T por el menú) agrega una fila;
    - un clic en la primera fila la activa (`data-active="true"` en la primera pestaña);
    - un clic en "Rutas" vuelve a `[data-testid="view-routes"]`.

- [ ] **Paso 2:** fallan.

- [ ] **Paso 3: implementar**
  - `aria-pressed` es verdadero en la vista activa cuando la barra está visible.
  - La etiqueta de cada botón ya no dice "(más adelante)".
  - Cada fila de Consolas muestra el color del proyecto, el indicador de Claude (`claudeIndicator`), el nombre (`composeTabName`), la rama (`git.branch`) y el comando en curso.

- [ ] **Paso 4:** pasan. Correr también `tests/e2e/routes.spec.ts`, que depende de la barra lateral.

- [ ] **Paso 5: commit** `feat: la barra de actividad cambia de vista y la vista de consolas abiertas`.

### Tarea 8: sesiones de Claude Code en el proceso principal

**Archivos:**
- Crear: `src/shared/sessions.ts` y `src/main/claude/sessions.ts`.
- Modificar: `src/main/ipc.ts` (`registerSessionsIpc`), `src/main/validate.ts` (`asOptionalAbsolutePath`), `src/main/index.ts`, `src/shared/api.ts` y `src/preload/index.ts`.
- Pruebas: `tests/unit/sessions.test.ts`, con fixtures generados en un tmpdir dentro de la prueba.

**Interfaces:**
- Produce:
  - `encodeProjectDir(path: string): string`, que reemplaza todo carácter que no sea `[A-Za-z0-9]` por `-`;
  - `summarizeSessionLines(lines: string[]): { title: string | null; lastPrompt: string | null; cwd: string | null; branch: string | null }`;
  - `class ClaudeSessions { constructor(d: { projectsDir: string; readSlice?: (file: string, start: number, length: number) => Promise<string>; stat?: …; readdir?: … }); list(root: string | null): Promise<ClaudeSession[]> }`;
  - el canal `sessions:list`;
  - `projectsDir` es `join(homedir(), '.claude', 'projects')`. En las e2e, `HOME` es temporal y no hace falta otra variable.

- [ ] **Paso 1: escribir las pruebas que fallan**
  - `encodeProjectDir('/Users/a/.claude/x_y')` da `'-Users-a--claude-x-y'`.
  - `summarizeSessionLines`:
    - toma el **último** `ai-title.aiTitle`, el último `last-prompt.lastPrompt` y el último `cwd` y `gitBranch` de cualquier línea que los tenga;
    - **Foco 2:** ignora las líneas que no son JSON, incluida la última cortada a la mitad.
  - `ClaudeSessions.list('/p/proj')`, en un tmpdir con:
    - las carpetas `-p-proj` (2 sesiones), `-p-proj-sub` (1 sesión con `cwd: '/p/proj/sub'`), `-p-projx` (con `cwd: '/p/projx'`, que no debe salir) y `-p-proj-falso` (con `cwd: '/otro'`, que no debe salir);
    - devuelve 3, ordenadas por mtime descendente, con `id` igual al nombre del archivo sin `.jsonl`;
    - los archivos que no se llaman `<uuid>.jsonl` se ignoran;
    - el título cae a `lastPrompt` (limpiado y cortado a 120) y si no hay nada, a `'Sesión sin título'`;
    - un archivo de 1 MB con el `ai-title` solo al principio se encuentra igual, porque se lee el principio si el final no lo tiene;
    - la segunda llamada sin cambios no vuelve a leer: `readSlice` espiado se llama 0 veces más;
    - devuelve como mucho 50.
  - `list(null)` devuelve las 100 más recientes de todas las carpetas.
  - Si `projectsDir` no existe, devuelve `[]`.

- [ ] **Paso 2:** fallan.

- [ ] **Paso 3:** implementar. Se leen 256 KB del final y, si falta el título, 64 KB del principio. El primer trozo de una lectura por el final empieza a mitad de línea, así que se descarta su primera línea. El caché va por ruta, `mtimeMs` y `size`. Las carpetas candidatas son la de `encodeProjectDir(root)` y las que empiezan con ella más `-`. Después se confirma con el `cwd` de la sesión.

- [ ] **Paso 4:** pasan.

- [ ] **Paso 5: commit** `feat: lectura de las sesiones de Claude Code por proyecto`.

### Tarea 9: la vista Sesiones y retomar una sesión

**Archivos:**
- Crear: `src/renderer/src/components/sessions/SessionsView.tsx`.
- Modificar:
  - `src/renderer/src/state/store.ts`: `addConsole(cwd?: string, opts?: { initialCommand?: string })` escribe `initialCommand + '\r'` en el primer `promptStart` de esa consola, y `appStore.resumeSession(s: ClaudeSession)`;
  - `src/renderer/src/state/consoleState.ts`, si hace falta un campo `pendingCommand`;
  - `Sidebar.tsx` y `styles.css`.
- Pruebas: `tests/unit/store.test.ts` (ampliar), `tests/unit/time.test.ts` (si se agrega `formatRelative`) y `tests/e2e/sessions.spec.ts`.

**Interfaces:**
- Consume: `window.termia.sessions.list` (Tarea 8) y `SidebarView` (Tarea 7).
- Produce:
  - `formatRelative(ms: number, now: number): string` en `src/shared/time.ts`, que da "hace 5 min", "hace 2 h", "ayer" o "hace 3 días";
  - `isSessionId(x: string): boolean`, que valida un UUID en minúsculas o mayúsculas.

- [ ] **Paso 1: escribir las pruebas que fallan**
  - `resumeSession({ id: 'no-uuid', … })` no abre nada.
  - Con un UUID válido, llama a `pty.spawn` con el `cwd` de la sesión y, al llegar el primer `promptStart`, escribe `claude --resume <uuid>\r` una sola vez. Un segundo `promptStart` no vuelve a escribir.
  - `formatRelative` cubre los cuatro tramos.
  - E2E en `sessions.spec.ts`:
    - en `prepare` se crea `<home>/.claude/projects/<encode(home + '/proj')>/<uuid>.jsonl` con una línea `ai-title` ("Arreglar el login") y otra con `cwd: <home>/proj`, y se crea la carpeta `proj`;
    - se hace `cd ~/proj` en la consola y se abre la vista Sesiones;
    - la vista muestra "Arreglar el login";
    - un clic abre una pestaña nueva, y su terminal contiene `claude --resume <uuid>`.

- [ ] **Paso 2:** fallan.

- [ ] **Paso 3: implementar la vista**
  - Muestra el encabezado con el nombre del proyecto activo y un interruptor "Todos los proyectos" (`aria-pressed`).
  - Cada fila muestra el título, la fecha relativa y la rama, y lleva `data-testid="session"`.
  - Se recarga al montarse, al cambiar `project.root` de la activa y cada 30 s mientras está montada.
  - Sin proyecto ni el interruptor, lista las de todos.
  - Si no hay sesiones, dice "No hay sesiones de Claude Code en este proyecto."

- [ ] **Paso 4:** pasan.

- [ ] **Paso 5: commit** `feat: vista de sesiones de Claude Code para retomarlas`.

### Tarea 10: Sistema en el proceso principal (`caffeinate` y servicios)

**Archivos:**
- Crear: `src/shared/system.ts`, `src/main/system/pmset.ts`, `src/main/system/CaffeinateManager.ts`, `src/main/system/ServicesManager.ts` y `src/main/system/SystemService.ts`, que junta las dos y emite el snapshot.
- Modificar: `src/main/ipc.ts` (`registerSystemIpc`), `src/main/validate.ts` (`asPid` y `asServiceAction`), `src/main/index.ts`, `src/shared/api.ts` y `src/preload/index.ts`.
- Pruebas: `tests/unit/pmset.test.ts`, `tests/unit/CaffeinateManager.test.ts`, `tests/unit/ServicesManager.test.ts` y `tests/integration/caffeinate.test.ts`.

**Interfaces:**
- Consume: `runCommand` y `ToolEnv` (Tarea 1), y `loadLocalConfig` y `ServiceConfig` (Tarea 2).
- Produce:
  - `parseAssertions(stdout: string): { pid: number; process: string; kinds: string[]; since: string | null }[]`, para las líneas `pid 123(caffeinate): [0x…] 00:10:00 PreventUserIdleSystemSleep named: "…"`, agrupadas por pid;
  - `parsePsParents(stdout: string): Map<number, { ppid: number; comm: string }>`, para la salida de `ps -axo pid=,ppid=,comm=`;
  - `class CaffeinateManager { constructor(d: { spawnCaffeinate: () => { pid: number; kill(): void; onExit(cb: () => void): void }; run: typeof runCommand; selfPid: number }); isOn(): boolean; setOn(on: boolean): void; holders(): Promise<AwakeHolder[]>; terminate(pid: number): Promise<void>; dispose(): void }`;
  - `class ServicesManager { constructor(d: { run: typeof runCommand; tools: ToolEnv; loadConfig: () => Promise<{ config: LocalConfig; error: string | null }>; onChange: () => void }); statuses(): ServiceStatus[]; configError(): string | null; refresh(): Promise<void>; act(index: number, action: ServiceAction): Promise<void>; dispose(): void }`;
  - `class SystemService { snapshot(): Promise<SystemSnapshot>; setAwake(on: boolean); terminate(pid: number); service(index, action); start(); stop() }`, que emite `system:changed`.

- [ ] **Paso 1: escribir las pruebas que fallan**
  - `parseAssertions`, con una salida real de `pmset -g assertions` copiada a la prueba con PIDs y nombres genéricos:
    - devuelve los procesos de la sección "Listed by owning process";
    - junta varias aserciones del mismo pid;
    - ignora la sección de totales.
  - `CaffeinateManager`:
    - `setOn(true)` lanza `caffeinate -dims -w <selfPid>` una vez;
    - `setOn(false)` lo mata;
    - si el proceso muere solo, `isOn()` pasa a falso;
    - `holders()` marca `own` en el pid propio y `orphan` en un `caffeinate` cuyo `ppid` es 1, y pone `parent` con el `comm` del padre;
    - `terminate(pid)` lanza `InvalidInputError` si el pid no es un `caffeinate` huérfano del último `holders()`. Para un huérfano corre `kill -TERM <pid>` por `runCommand('/bin/kill', ['-TERM', String(pid)])`;
    - **Foco 4:** `dispose()` mata el propio.
  - `ServicesManager`:
    - `refresh()` corre `status` de cada servicio con `timeoutMs: 5000`. El código 0 da `'on'`, otro código da `'off'` y un vencimiento o un ejecutable inexistente dan `'unknown'` con `lastError`;
    - `act(i, 'start')` usa `timeoutMs: 60000`, marca `busy` mientras corre, llama a `onChange` y después refresca;
    - `act(i, 'detail')` usa `timeoutMs: 15000` y guarda `detail` con `cleanText(stdout, 4000)`;
    - un servicio sin `start` da `canStart` falso, y `act` lanza `InvalidInputError`;
    - **Foco 3:** un `status` con un ejecutable inexistente deja `lastError` en `'No encontré «x» en el PATH'`.
  - Integración: `spawnCaffeinate` real con `-w` sobre un proceso hijo `sleep 2`. Al terminar ese proceso, el `caffeinate` también termina antes de 5 s.

- [ ] **Paso 2:** fallan.

- [ ] **Paso 3: implementar**
  - El `spawnCaffeinate` real usa `child_process.spawn('/usr/bin/caffeinate', ['-dims', '-w', String(process.pid)])`.
  - `holders()` corre `/usr/bin/pmset -g assertions` y `/bin/ps -axo pid=,ppid=,comm=`, los dos con `timeoutMs: 5000`.
  - `SystemService` refresca los servicios cada 30 s.
  - En `index.ts`, `will-quit` llama a `stop()` y `dispose()`.

- [ ] **Paso 4:** pasan.

- [ ] **Paso 5: commit** `feat: caffeinate propio, quién mantiene despierta la Mac y servicios configurables`.

### Tarea 11: la vista Sistema y el ícono de la barra de menú

**Archivos:**
- Crear:
  - `src/renderer/src/components/system/SystemView.tsx`;
  - `src/main/tray/trayMenu.ts` (puro) y `src/main/tray/AppTray.ts`;
  - `resources/tray/trayTemplate.png` (18×18) y `resources/tray/trayTemplate@2x.png` (36×36), en negro con transparencia;
  - `scripts/make-tray-icon.mjs`, que genera los PNG con `zlib` de Node, sin dependencias.
- Modificar: `electron-builder.yml` y `electron-builder.test.yml` (`extraResources` de `resources/tray` → `tray`), `src/main/index.ts`, `Sidebar.tsx` y `styles.css`.
- Pruebas: `tests/unit/trayMenu.test.ts` y `tests/e2e/system.spec.ts`.

**Interfaces:**
- Consume: `SystemService` y `SystemSnapshot` (Tarea 10), y `LimitsSnapshot` (`src/shared/limits.ts`).
- Produce: `buildTrayMenu(s: { system: SystemSnapshot; limits: LimitsSnapshot; now: number }, actions: { toggleAwake(): void; service(i: number, a: ServiceAction): void; open(): void; quit(): void }): MenuItemConstructorOptions[]` y `trayTitle(limits: LimitsSnapshot): string`.

- [ ] **Paso 1: escribir las pruebas que fallan**
  - `buildTrayMenu`:
    - el primer ítem es "Claude: 5 h 42 % · 7 días 18 %", deshabilitado. Sin datos dice "Claude: sin dato";
    - le sigue "Mantener la Mac despierta", de tipo `checkbox`, con `checked` igual a `awake`;
    - "Otros la mantienen despierta: 2", deshabilitado, cuenta los holders que no son `own`;
    - cada servicio da un submenú `"<nombre>: encendido"`, `"apagado"` o `"sin estado"`, con "Encender" y "Apagar" según `canStart` y `canStop`, deshabilitados si `busy`;
    - al final van "Abrir TermIA" y "Salir de TermIA".
  - `trayTitle` da `'42 %'` con `fiveHour` igual a 42 y `''` sin dato.
  - E2E en `system.spec.ts`, con el `config.json` escrito en `prepare` en `userData`: un servicio "Falso", cuyo `estado` es `['/bin/test', '-f', '<tmp>/on']`, `encender` es `['/usr/bin/touch', '<tmp>/on']` y `apagar` es `['/bin/rm', '-f', '<tmp>/on']`:
    - se abre la vista Sistema;
    - `[data-testid="service"]` contiene "Falso" y "Apagado";
    - un clic en "Encender" hace que diga "Encendido";
    - el interruptor `[data-testid="awake-toggle"]` cambia `aria-checked` a `true`, y un `pgrep -f "caffeinate -dims -w <pid de la app>"` encuentra el proceso;
    - al apagarlo, deja de encontrarlo.

- [ ] **Paso 2:** fallan.

- [ ] **Paso 3: implementar**
  - **El ícono:** `AppTray` crea un `Tray` con `nativeImage.createFromPath(<recursos>/tray/trayTemplate.png)` y `setTemplateImage(true)`. Usa `setTitle(trayTitle(...))` y arma el menú con `Menu.buildFromTemplate(buildTrayMenu(...))` cada vez que cambian el sistema o los límites. La ruta de recursos se arma como `integrationDir`: `resourcesPath` en la app empaquetada y `appPath/resources` en desarrollo.
  - **El dibujo:** un prompt `>_` sobre un rectángulo redondeado, a 1,5 px de trazo en 18 px.
  - **La vista Sistema**, en tres bloques:
    - "Mantener la Mac despierta": un interruptor con `role="switch"`;
    - "Quién la mantiene despierta": una lista con proceso, PID, qué impide, desde cuándo y "lanzado por <padre>", más "Terminar" en los huérfanos con `ConfirmDialog`: "¿Terminar caffeinate (PID n)? Lleva <since> impidiendo el reposo.";
    - "Servicios": cada uno con su estado, sus botones y "Detalle" (texto en `<pre>`). Si no hay servicios, explica que se configuran en `config.json` y muestra la ruta de la carpeta de datos.

- [ ] **Paso 4:** pasan. Correr también `npm run test:packaged`, que compila la variante de prueba en `release-test/`, para comprobar que el ícono entra en el `.app`.

- [ ] **Paso 5: commit** `feat: vista Sistema e ícono en la barra de menú con límites, caffeinate y servicios`.

### Tarea 12: Puertos en el proceso principal

**Archivos:**
- Crear: `src/shared/ports.ts`, `src/main/ports/lsof.ts`, `src/main/ports/routerRules.ts` y `src/main/ports/PortsService.ts`.
- Modificar:
  - `src/main/pty/PtyManager.ts`: agregar `readonly pid: number` a `PtyLike` y `shellPids(): Map<ConsoleId, number>`;
  - `src/main/ipc.ts` (`registerPortsIpc`), `src/main/validate.ts` (`asPort`), `src/main/index.ts`, `src/shared/api.ts` y `src/preload/index.ts`.
- Pruebas: `tests/unit/lsof.test.ts`, `tests/unit/routerRules.test.ts`, `tests/unit/PortsService.test.ts` y `tests/unit/PtyManager.test.ts` (ampliar).

**Interfaces:**
- Consume: `runCommand` y `ToolEnv` (Tarea 1), `loadLocalConfig` y `fillPort` (Tarea 2), y `parsePsParents` (Tarea 10).
- Produce:
  - `parseLsofListen(stdout: string): { port: number; pid: number; process: string; addresses: string[] }[]`, para la salida `-F pcn`: líneas `p<pid>`, `c<comm>` y `n<addr>:<port>`;
  - `exposureOf(addresses: string[]): Exposure`. `'all'` si alguna es `*`, `0.0.0.0` o `[::]`; `'local'` si todas son `127.0.0.1` o `[::1]`; `'address'` en otro caso;
  - `consoleForPid(pid: number, parents: Map<number, { ppid: number }>, shells: Map<ConsoleId, number>): ConsoleId | null`, que sube por el árbol con 64 pasos como máximo;
  - `parseRouterList(stdout: string): { rules: RouterRule[]; other: string[] }`;
  - `class PortsService { list(): Promise<ListeningPort[]>; kill(pid: number): Promise<void>; routerConfigured(): Promise<boolean>; routerList(): Promise<RouterResult>; routerOpen(port: number): Promise<RouterResult>; routerClose(port: number): Promise<RouterResult>; dispose(): void }`.

- [ ] **Paso 1: escribir las pruebas que fallan**
  - `parseLsofListen`:
    - junta `*:3000` y `[::]:3000` del mismo pid en un solo puerto con dos direcciones;
    - separa los puertos distintos del mismo proceso;
    - ordena por puerto.
  - `exposureOf` cubre los tres casos.
  - `consoleForPid` encuentra al nieto de una shell y da `null` para un proceso ajeno o para un ciclo.
  - `parseRouterList`:
    - `'ON   TCP            8080 -> 192.168.0.5:8080  dev-8080'` da `{ active: true, proto: 'TCP', external: '8080', target: '192.168.0.5:8080', name: 'dev-8080', protected: false, externalPort: 8080 }`;
    - con `[protegida]` da `protected: true`;
    - un rango `8000:8010` da `externalPort: null`;
    - `(sin reglas)` y las líneas raras van a `other`.
  - `PortsService`:
    - `list()` corre `/usr/sbin/lsof` con exactamente `['-nP', '-iTCP', '-sTCP:LISTEN', '-F', 'pcn']` y `timeoutMs: 5000`;
    - `kill(pid)` lanza `InvalidInputError` si el pid no salió en el último `list()`. Si salió, corre `/bin/kill -TERM`;
    - `routerOpen(p)` usa `fillPort(config.portForward.open, p)` con `timeoutMs: 90000` y después corre `list` para devolver las reglas;
    - `routerClose(p)` lanza `InvalidInputError` si `p` no es el `externalPort` de una regla **no protegida** del último `routerList()`;
    - sin `portForward`, `routerConfigured()` es falso y las acciones del router lanzan;
    - **Foco 3:** un `listar` cuyo ejecutable no existe da `ok: false` y `error: 'No encontré «x» en el PATH'`.
  - `PtyManager.shellPids()` devuelve el pid de cada consola viva.

- [ ] **Paso 2:** fallan.

- [ ] **Paso 3:** implementar. `list()` corre en paralelo `lsof` y `/bin/ps -axo pid=,ppid=,comm=`, para calcular `consoleId`.

- [ ] **Paso 4:** pasan.

- [ ] **Paso 5: commit** `feat: puertos que escuchan y reenvío configurable en el router`.

### Tarea 13: la vista Puertos

**Archivos:**
- Crear: `src/renderer/src/components/ports/PortsView.tsx`.
- Modificar: `Sidebar.tsx` y `styles.css`.
- Pruebas: `tests/e2e/ports.spec.ts` y `tests/e2e/fixtures/fake-router.sh`.

**Interfaces:**
- Consume: `window.termia.ports` (Tarea 12), `ConfirmDialog` y `window.termia.openExternal`.

- [ ] **Paso 1: escribir la prueba que falla** (`ports.spec.ts`)
  - La prueba levanta un servidor `node:http` en `127.0.0.1` con puerto 0 y lee el puerto asignado.
  - En `prepare`, el `config.json` apunta `reenvio` a `fake-router.sh` (`listar`, `abrir {puerto}` y `cerrar {puerto}`):
    - `listar` imprime una regla `ON TCP 9999 -> 192.168.0.5:9999 dev-9999` y una protegida `ON TCP 7547 -> 192.168.0.1:7547 SISTEMA_X  [protegida]`;
    - `abrir` y `cerrar` registran la llamada en un archivo.
  - En la vista Puertos:
    - `[data-testid="port"]` con el puerto del servidor muestra "solo esta Mac";
    - un clic en "Leer reglas" lista dos reglas. La protegida no tiene botón "Cerrar" y la otra sí;
    - "Abrir en el router" en el puerto del servidor muestra la confirmación, con el texto "expone el puerto" y el aviso de solo esta Mac;
    - al confirmar, el archivo de registro contiene `open <puerto>`;
    - "Cerrar" en `dev-9999`, al confirmar, registra `close 9999`.

- [ ] **Paso 2:** falla.

- [ ] **Paso 3: implementar**
  - **La lista de puertos** se refresca cada 5 s mientras la vista está montada, y con el botón "Actualizar". Cada fila tiene `data-testid="port"` y muestra:
    - el puerto en monoespaciada, el proceso y el PID;
    - dónde escucha, con un chip: "todas las interfaces" en `--claude`, "solo esta Mac" en `--muted` o la dirección;
    - el nombre de la consola, si tiene, con un clic que la activa;
    - las acciones: Abrir (`openExternal('http://localhost:<p>')`), Copiar URL, Terminar (con confirmación) y "Abrir en el router" (solo si hay reenvío).
  - **El bloque del router** muestra "Leer reglas", un estado de carga ("Leyendo el router…"), la lista de reglas, la salida del último comando en `<pre>` y el error, si hay.
  - Las acciones del router deshabilitan los botones mientras corren.

- [ ] **Paso 4:** pasa.

- [ ] **Paso 5: commit** `feat: vista de puertos con reenvío en el router y confirmación`.

### Tarea 14: MRs y pipelines en el proceso principal

**Archivos:**
- Crear: `src/shared/forge.ts`, `src/main/forge/remote.ts`, `src/main/forge/github.ts`, `src/main/forge/gitlab.ts` y `src/main/forge/ForgeService.ts`.
- Modificar: `src/main/ipc.ts` (`registerForgeIpc`), `src/main/validate.ts` (`asBranchName`), `src/main/index.ts`, `src/shared/api.ts` y `src/preload/index.ts`.
- Pruebas: `tests/unit/remote.test.ts`, `tests/unit/github.test.ts`, `tests/unit/gitlab.test.ts` y `tests/unit/ForgeService.test.ts`.

**Interfaces:**
- Consume: `runCommand`, `ToolEnv` y `TestOverrides` (Tarea 1), y `loadLocalConfig` (Tarea 2).
- Produce:
  - `parseRemoteUrl(url: string): { host: string; path: string } | null`, que acepta `git@host:a/b.git`, `ssh://git@host:2222/a/b.git`, `https://host/a/b(.git)` y `https://user@host/a/b`;
  - `forgeKindFor(host: string, gitlabHosts: string[]): ForgeKind | null`: `github.com` da `'github'`, un host que contiene `gitlab` o está en `gitlabHosts` da `'gitlab'` y cualquier otro da `null`;
  - `githubOverview(d: { run; ghBin: string; env }, repo: string, branch: string | null): Promise<ForgeOverview>`;
  - `gitlabOverview(d: { fetch: typeof fetch; apiBase: string; token: string }, host: string, path: string, branch: string | null): Promise<ForgeOverview>`;
  - `readGitlabToken(run, securityBin: string, secret: string): Promise<string | null>`;
  - `class ForgeService { overview(root: string, branch: string | null): Promise<ForgeOverview> }`, con caché de 15 s por `(root, branch)`.

- [ ] **Paso 1: escribir las pruebas que fallan**
  - `parseRemoteUrl` cubre los cuatro formatos, saca `.git` y rechaza `file:///x` y rutas locales.
  - `forgeKindFor` cubre los tres casos.
  - `githubOverview`, con un `run` falso que responde JSON fijo:
    - corre `gh pr list --repo a/b --state open --limit 30 --json number,title,headRefName,author,isDraft,url,updatedAt,reviewDecision,statusCheckRollup`;
    - el PR de la rama actual queda en `current`;
    - `reviewDecision 'APPROVED'` da `approved: true`;
    - el `statusCheckRollup` con una `conclusion: 'FAILURE'` da `pipeline: 'failed'`;
    - el pipeline de la rama sale de `gh run list --repo a/b --branch <rama> --limit 1 --json databaseId,status,conclusion,url,headBranch,updatedAt`. Si falló, de `gh run view <id> --repo a/b --json jobs` se toman los jobs con `conclusion 'failure'` y el nombre del primer step fallido como `reason`;
    - si `gh` no existe, da `{ status: 'needs-auth', kind: 'github', message: 'Instala gh y corre gh auth login para ver los PR' }`;
    - si `gh` sale con "not logged" o "auth", da `needs-auth`;
    - los títulos pasan por `cleanText`.
  - `gitlabOverview`, con un `fetch` falso:
    - pide `GET <apiBase>/projects/<encodeURIComponent(path)>/merge_requests?state=opened&per_page=30&order_by=updated_at` con el encabezado `PRIVATE-TOKEN`;
    - el pipeline sale de `/pipelines?ref=<rama>&per_page=1`. Si falló, de `/pipelines/<id>/jobs?scope[]=failed&per_page=50`, con `failure_reason` como `reason`, y `yaml_errors` del pipeline si lo trae;
    - un 401 da `needs-auth`;
    - **el token nunca aparece** en el `message` de un error, aunque el servidor lo devuelva en el cuerpo;
    - cada `fetch` lleva `AbortSignal.timeout(10000)`.
  - `readGitlabToken` corre `<securityBin> find-generic-password -s termia:<secret> -w` con `timeoutMs: 5000`. Si el código es distinto de 0, da `null`.
  - `ForgeService.overview`:
    - corre `git -C root remote get-url origin`;
    - sin remota da `no-remote` y con un host desconocido da `unsupported`;
    - en GitLab sin token da `{ status: 'needs-auth', kind: 'gitlab', message: 'Guarda un token de solo lectura con: termia-secreto guardar gitlab GITLAB_TOKEN' }`, adaptado si `secret` no es `'gitlab'`;
    - `apiBase` es `https://<host>/api/v4`, salvo `TestOverrides.gitlabApiBase`;
    - las URL que devuelve deben ser `https:` y del mismo host; las demás se cambian por `null` o se descarta el elemento.

- [ ] **Paso 2:** fallan.

- [ ] **Paso 3: implementar**
  - `ghBin` sale de `TestOverrides.ghBin`, o si no, de `tools.which('gh')`.
  - `securityBin` sale de `TestOverrides.securityBin`, o si no, es `/usr/bin/security`.

- [ ] **Paso 4:** pasan.

- [ ] **Paso 5: commit** `feat: merge requests y pipelines de GitHub (gh) y GitLab (API con token del Llavero)`.

### Tarea 15: la vista Merge requests

**Archivos:**
- Crear: `src/renderer/src/components/mrs/MergeRequestsView.tsx`.
- Modificar: `Sidebar.tsx` y `styles.css`.
- Pruebas: `tests/e2e/mrs.spec.ts` y `tests/e2e/fixtures/fake-gh.sh`.

**Interfaces:**
- Consume: `window.termia.forge.overview` (Tarea 14) y `ConsoleState.git.branch` (Tarea 4).

- [ ] **Paso 1: escribir la prueba que falla** (`mrs.spec.ts`)
  - En `prepare` se crea un repo en `<home>/proj` con la remota `git@github.com:ejemplo/proj.git` y la rama `fix/ci`.
  - `fake-gh.sh` responde según los argumentos:
    - `pr list` devuelve dos PR, uno de `fix/ci` con un check fallido;
    - `run list` devuelve una corrida fallida;
    - `run view` devuelve un job fallido "test" con el step "npm test".
  - Se lanza con `TERMIA_GH_BIN` y, en la consola, se hace `cd ~/proj`.
  - La vista Merge requests muestra:
    - "Esta rama" con el PR de `fix/ci`;
    - el pipeline "Falló" con el job "test · npm test";
    - "Abiertos" con 2 filas `[data-testid="mr"]`.
  - Una segunda prueba, sin remota, muestra "Este repo no tiene remota origin".

- [ ] **Paso 2:** falla.

- [ ] **Paso 3: implementar la vista**
  - **Encabezado:** proyecto · GitHub o GitLab · `repo`, con el botón "Actualizar".
  - **Estados sin datos:** `needs-auth` muestra el mensaje y el comando en monoespaciada, con "Copiar". `no-remote`, `unsupported` y `error` muestran su mensaje.
  - **"Esta rama":**
    - el MR o PR con número, título, borrador o aprobado, y un clic que lo abre;
    - el pipeline, con un chip de color: verde en `--ok`, rojo en `--fail`, ámbar en `--claude` mientras corre y gris en los demás;
    - los jobs fallidos, con `reason`, y `yamlErrors` en `<pre>`.
  - **"Abiertos":** cada fila muestra número, título, rama, autor, fecha relativa y el punto del pipeline.
  - **Actualización:** al montar la vista, al cambiar la raíz o la rama de la consola activa, cada 60 s y con "Actualizar". Sin proyecto `inRepo`, dice "Abre una consola dentro de un repo git".
  - Todas las URL se abren con `window.termia.openExternal`.

- [ ] **Paso 4:** pasa.

- [ ] **Paso 5: commit** `feat: vista de merge requests y pipelines de la rama`.

### Tarea 16: README, revisión final y app

**Archivos:**
- Modificar: `README.md`. Reemplazar "Lo que viene" por las secciones nuevas: Barra de estado y git, Explicar con Claude, Sesiones, Sistema y barra de menú, Puertos, Merge requests y pipelines, y `config.json`. Usar el mismo JSON de ejemplo de la spec, con nombres genéricos.

- [ ] **Paso 1:** escribir el README. Revisar el diff completo de la rama (`git diff main`) con la lista de nombres prohibidos que está en el registro privado de esta iteración, `docs/privado/2026-11-22-funciones-registro.md`. No debe aparecer ninguno. `192.168.0.x` en las pruebas está permitido, porque es un ejemplo genérico.
- [ ] **Paso 2:** `npm run typecheck`, `npm test`, `npm run test:integration` y `npm run test:e2e` completos, en verde.
- [ ] **Paso 3:** compilar la app instalable en `release-next/`, sin tocar `release/`, que es decisión del usuario: `npx electron-vite build && npx electron-builder --mac --arm64 -c.directories.output=release-next`. Después, `TERMIA_RELEASE_DIR=release-next npm run test:packaged` en verde.
- [ ] **Paso 4: commit** `docs: README con las funciones nuevas`.
- [ ] **Paso 5:** si el README cambió algo empaquetado, volver a compilar `release-next/`.
