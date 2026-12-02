# Reabrir las consolas: plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** al volver a abrir TermIA vuelven las pestañas que había al cerrarla, y donde corría Claude la consola escribe sola `claude --resume <sesión>`.

**Architecture:**
- La interfaz le informa al proceso principal la disposición de las pestañas cada vez que cambia.
- El proceso principal es el dueño de `consolas.json`. Busca la sesión de Claude de cada consola en `~/.claude/sessions/<pid>.json`, recorriendo los procesos que descienden de la shell de esa consola. Fija la foto al cerrar, antes de cortar las shells.
- Al abrir, el proceso principal arma un plan de restauración con las carpetas y los archivos que todavía existen, y la interfaz lo restaura de una vez.

**Tech Stack:** Electron 45, TypeScript, React, xterm.js, node-pty, vitest (unitarias), Playwright (de punta a punta).

**Spec:** `docs/superpowers/specs/2026-12-02-reabrir-consolas-design.md`

## Global Constraints

- Todo el texto visible va en español, con ortografía completa.
- Dos ajustes nuevos, los dos encendidos por omisión: `reopenConsoles` («Reabrir las consolas al volver a abrir TermIA») y `resumeClaude` («Retomar las sesiones de Claude»).
- Tope: 30 consolas y 50 archivos al leer `consolas.json`.
- Lo único que TermIA escribe en una consola al restaurar es `claude --resume <UUID>`, con el UUID validado por `isSessionId`.
- Todo lo que llega por IPC se valida en `src/main/validate.ts`: rutas absolutas sin caracteres de control y de largo máximo 4096, y tipos de pestaña conocidos.
- Las pruebas nunca leen el `~/.claude` real ni corren el `claude` real. Las de punta a punta usan la carpeta personal temporal de `launchApp`, y el `claude` falso se define como función en `<home>/.zshrc`, que la integración de TermIA carga.
- Lo publicado (código, comentarios, pruebas, este plan) no lleva datos personales ni rutas personales.
- El proceso principal vuelve a buscar sesiones cada 15 s mientras alguna consola tenga un comando en curso. Junta las escrituras con una espera de 500 ms y no escribe si nada cambió.
- Las pruebas empaquetadas y las de punta a punta abren ventanas que roban el foco: avisarle al usuario antes de correr suites largas.

## Review Focus

1. **Salir o caerse antes del primer informe de la interfaz** (⌘Q durante la restauración): la foto guardada debe quedar intacta, no vaciarse. → prueba en la Task 3.
2. **Carpetas con espacios, eñes o tildes** (`~/Mis cosas/año`): la consola reabre ahí, y la sesión de Claude se encuentra con la carpeta codificada por `encodeProjectDir`. → prueba de punta a punta en la Task 6.
3. **Un `consolas.json` enorme u hostil** (más de 1 MB, 500 pestañas, rutas con caracteres de control): se descarta o se recorta sin colgar el arranque. → prueba en la Task 1.
4. **Claude abierto en otra terminal (fuera de TermIA) o dos Claude en dos consolas de la misma carpeta:** cada consola se queda con el suyo y el de afuera se ignora. → prueba en la Task 2.
5. **Cancelar el diálogo «Hay comandos en curso»:** la foto no se fija, TermIA sigue informando, y un ⌘Q posterior sí la fija con lo último. → prueba de punta a punta en la Task 6.

---

### Task 1: Tipos de la disposición, los dos ajustes y la validación del informe

**Files:**
- Create: `src/shared/layout.ts`
- Modify: `src/shared/settings.ts` (agregar `reopenConsoles` y `resumeClaude` a `Settings` y `DEFAULT_SETTINGS`)
- Modify: `src/main/validate.ts` (agregar `asLayoutReport`)
- Test: `tests/unit/layout.test.ts` (nuevo), `tests/unit/settings.test.ts`, `tests/unit/validate.test.ts`

**Interfaces:**
- Produces (en `src/shared/layout.ts`):

```ts
export const MAX_RESTORED_CONSOLES = 30
export const MAX_RESTORED_EDITORS = 50
export const MAX_REPORTED_TABS = 200
export const MAX_TAB_NAME = 200

export interface ClaudeResume { sessionId: string; cwd: string }

export type SavedTab =
  | { kind: 'console'; cwd: string | null; name: string | null; pinned: boolean; claude: ClaudeResume | null; active: boolean }
  | { kind: 'editor'; root: string; rel: string; active: boolean }
  | { kind: 'settings'; active: boolean }
export interface SavedLayout { tabs: SavedTab[]; colors: Record<string, PaletteColor> }

// Lo que manda la interfaz: con el id de cada consola (para hallar su shell),
// si corre un comando y, para una consola restaurada con Claude, la sesión que
// se retomó mientras ese comando no termine.
export type ReportedTab =
  | { kind: 'console'; id: ConsoleId; cwd: string | null; name: string | null; pinned: boolean; running: boolean; resumeHint: ClaudeResume | null; active: boolean }
  | { kind: 'editor'; root: string; rel: string; active: boolean }
  | { kind: 'settings'; active: boolean }
export interface LayoutReport { tabs: ReportedTab[]; colors: Record<string, PaletteColor> }

// Lo que la interfaz restaura: carpetas ya comprobadas.
export type PlannedTab =
  | { kind: 'console'; cwd: string; name: string | null; pinned: boolean; resume: string | null; missing: string | null; active: boolean }
  | { kind: 'editor'; root: string; rel: string; active: boolean }
  | { kind: 'settings'; active: boolean }
export interface RestorePlan { tabs: PlannedTab[]; colors: Record<string, PaletteColor> }

export function sanitizeSavedLayout(raw: unknown): SavedLayout | null
```

- Produces: `asLayoutReport(x: unknown): LayoutReport` en `src/main/validate.ts`.
- Produces: `Settings.reopenConsoles: boolean` y `Settings.resumeClaude: boolean`, los dos `true` por omisión.

- [ ] **Step 1: Escribir las pruebas que fallan**

En `tests/unit/layout.test.ts`, para `sanitizeSavedLayout`:
- `null`, un arreglo, `{ version: 2 }` o `{ version: 1, tabs: 'x' }` → `null`;
- con un archivo válido de tres pestañas (consola con Claude, editor y Configuración), la salida es igual a la entrada sin `version`;
- se descartan las entradas inválidas y se conservan las demás:
  - `cwd` relativa, con `\u0007` o de más de 4096 caracteres;
  - `rel` vacía o con `\0`;
  - `kind` desconocido;
  - `sessionId` que no es UUID (entonces `claude: null` y la consola se conserva);
  - `name` de más de 200 caracteres (se corta a 200);
- 40 consolas y 60 editores → quedan las primeras 30 y los primeros 50, en su orden;
- dos pestañas con `active: true` → solo la primera queda activa;
- `colors` con un color que no es de la paleta (`isPaletteColor`) o una clave no absoluta → esa entrada se descarta.

En `tests/unit/validate.test.ts`, para `asLayoutReport`:
- un informe válido devuelve lo mismo;
- lanza `InvalidInputError` con más de 200 pestañas, un `id` de consola que no es UUID v4, `running` que no es booleano, una ruta relativa o un `resumeHint.sessionId` que no es UUID.

En `tests/unit/settings.test.ts`: `DEFAULT_SETTINGS.reopenConsoles === true`, `DEFAULT_SETTINGS.resumeClaude === true`, y `isValidSetting('reopenConsoles', 'sí') === false`.

- [ ] **Step 2: Correrlas y ver que fallan**

Run: `npm test -- tests/unit/layout.test.ts tests/unit/validate.test.ts tests/unit/settings.test.ts`
Expected: FAIL (no existe `src/shared/layout.ts`, ni `asLayoutReport`, ni los ajustes).

- [ ] **Step 3: Implementar**

- `sanitizeSavedLayout` exige `version: 1` y valida las rutas con la misma regla que `asAbsolutePath` (empieza con `/`, sin caracteres de control y de largo máximo 4096). Para eso, la regla se mueve a `src/shared/layout.ts` como `isAbsolutePathText(x: unknown): x is string`, y `validate.ts` la reusa.
- `asLayoutReport` lanza ante cualquier entrada inválida: el informe viene de la interfaz, no de un archivo, así que no se repara.
- Los dos ajustes se agregan al final de `Settings` y `DEFAULT_SETTINGS`.

- [ ] **Step 4: Correr las pruebas y ver que pasan**

Run: `npm test -- tests/unit/layout.test.ts tests/unit/validate.test.ts tests/unit/settings.test.ts && npm run typecheck`
Expected: PASS, sin errores de tipos.

- [ ] **Step 5: Commit**

```bash
git add src/shared/layout.ts src/shared/settings.ts src/main/validate.ts tests/unit/layout.test.ts tests/unit/settings.test.ts tests/unit/validate.test.ts
git commit -m "feat: la disposición de las pestañas, sus topes y los ajustes de reabrir y retomar"
```

---

### Task 2: Encontrar la sesión de Claude de cada consola

**Files:**
- Create: `src/main/restore/sessionFinder.ts`
- Test: `tests/unit/sessionFinder.test.ts`

**Interfaces:**
- Consumes: `ClaudeResume`, `isAbsolutePathText` (Task 1); `isSessionId` (`src/shared/sessions.ts`); `encodeProjectDir` (`src/main/claude/sessions.ts`).
- Produces:

```ts
export interface ProcEntry { pid: number; ppid: number }
export interface SessionFile { pid: number; sessionId: string; cwd: string }

export function parsePsTable(stdout: string): ProcEntry[]
// `name` es el nombre del archivo: «<pid>.json».
export function parseSessionFile(name: string, text: string): SessionFile | null
export function findConsoleSessions(
  shells: ReadonlyMap<ConsoleId, number>,
  procs: readonly ProcEntry[],
  files: readonly SessionFile[],
  hasTranscript: (f: SessionFile) => boolean
): Map<ConsoleId, ClaudeResume>

export interface SessionFinderDeps {
  sessionsDir: string  // ~/.claude/sessions
  projectsDir: string  // ~/.claude/projects
  ps: () => Promise<string | null>   // salida de `/bin/ps -A -o pid=,ppid=`, o null si falló
  psSync: () => string | null
}
export function lookupSessions(shells: ReadonlyMap<ConsoleId, number>, d: SessionFinderDeps): Promise<Map<ConsoleId, ClaudeResume>>
export function lookupSessionsSync(shells: ReadonlyMap<ConsoleId, number>, d: SessionFinderDeps): Map<ConsoleId, ClaudeResume>
```

- [ ] **Step 1: Escribir las pruebas que fallan**

`parsePsTable`:
- `"  1     0\n 501   1\n"` → `[{pid:1,ppid:0},{pid:501,ppid:1}]`;
- las líneas que no son dos enteros se ignoran.

`parseSessionFile`:
- con `'4242.json'` y `{"pid":4242,"sessionId":"<uuid>","cwd":"/p","kind":"interactive"}` → `{pid:4242, sessionId, cwd:'/p'}`;
- `null` si:
  - el `pid` no coincide con el nombre;
  - `kind` es `'bg'`;
  - el `sessionId` no es UUID;
  - `cwd` es relativa;
  - el JSON está roto;
  - el texto pasa de 64 KB;
  - el nombre no es `<dígitos>.json`.

`findConsoleSessions`, con la shell `c1` = 100, la shell `c2` = 200 y procesos 100→300 (claude), 300→400 (claude hijo), 200→500 (npx), 500→600 (claude) y 900→910 (claude de otra terminal):
- archivos para 300 y 600 → `c1` se queda con el de 300 y `c2` con el de 600 (descendiente indirecto);
- archivos para 300 y 400, los dos con transcripción → `c1` se queda con el de 300 (el más cercano);
- archivos para 300 (sin transcripción) y 400 (con ella) → `c1` se queda con el de 400;
- archivo para 910 → no le toca a ninguna consola;
- dos consolas con Claude en la misma carpeta (`cwd` igual) → cada una con su `sessionId`;
- una cadena de padres con un ciclo (5→6, 6→5) termina sin colgarse.

`lookupSessions` y `lookupSessionsSync`, con una carpeta temporal como `sessionsDir` y `projectsDir`:
- con `ps` que devuelve `null` → un mapa vacío;
- la transcripción se busca en `<projectsDir>/<encodeProjectDir(cwd)>/<sessionId>.jsonl`. Probarlo con una `cwd` con espacio y eñe (`/tmp/x/Mis cosas/año`).

- [ ] **Step 2: Correrlas y ver que fallan**

Run: `npm test -- tests/unit/sessionFinder.test.ts`
Expected: FAIL (no existe el módulo).

- [ ] **Step 3: Implementar**

- Al subir por la cadena de padres desde el pid del archivo se cuentan los saltos hasta dar con una shell. Hay un tope de 64 saltos y un conjunto de visitados.
- Por cada consola gana el candidato con menos saltos que tenga transcripción.
- Se leen como máximo 200 archivos `<pid>.json` de `sessionsDir`, cada uno de hasta 64 KB.
- La versión síncrona usa `readdirSync`, `readFileSync` y `existsSync`. La asíncrona usa `fs/promises`.
- El comentario de cabecera dice que el formato no está documentado, que se leyó de Claude Code 2.1.333 y 2.1.334, y que si cambia solo se toca este archivo.

- [ ] **Step 4: Correr las pruebas y ver que pasan**

Run: `npm test -- tests/unit/sessionFinder.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/main/restore/sessionFinder.ts tests/unit/sessionFinder.test.ts
git commit -m "feat: la sesión de Claude de cada consola, desde ~/.claude/sessions"
```

---

### Task 3: La foto, el plan de restauración y `LayoutStore`

**Files:**
- Create: `src/main/restore/layoutPlan.ts` (funciones puras)
- Create: `src/main/restore/LayoutStore.ts`
- Modify: `src/main/store/jsonFile.ts` (agregar `writeJsonAtomicSync`)
- Test: `tests/unit/layoutPlan.test.ts`, `tests/unit/LayoutStore.test.ts`, `tests/unit/jsonFile.test.ts`

**Interfaces:**
- Consumes: los tipos y `sanitizeSavedLayout` de la Task 1; `ClaudeResume` y el mapa por consola de la Task 2; `readJson` y `writeJsonAtomic` (`src/main/store/jsonFile.ts`).
- Produces:

```ts
// layoutPlan.ts
export function photoOf(r: LayoutReport, sessions: ReadonlyMap<ConsoleId, ClaudeResume>, resume: boolean): SavedLayout
export function planRestore(
  saved: SavedLayout,
  o: { resume: boolean; home: string },
  existing: { dirs: ReadonlySet<string>; files: ReadonlySet<string> }
): RestorePlan | null

// jsonFile.ts
export function writeJsonAtomicSync(file: string, data: unknown): void

// LayoutStore.ts
export interface LayoutStoreDeps {
  file: string                                   // <userData>/consolas.json
  home: string
  options: () => { reopen: boolean; resume: boolean }
  shellPids: () => ReadonlyMap<ConsoleId, number>
  lookup: (shells: ReadonlyMap<ConsoleId, number>) => Promise<Map<ConsoleId, ClaudeResume>>
  lookupSync: (shells: ReadonlyMap<ConsoleId, number>) => Map<ConsoleId, ClaudeResume>
  isDir: (p: string) => Promise<boolean>         // con tiempo límite, como resolveCwd
  isFile: (p: string) => Promise<boolean>
  setTimer: (fn: () => void, ms: number) => () => void
}
export class LayoutStore {
  constructor(d: LayoutStoreDeps)
  load(): Promise<void>
  plan(): Promise<RestorePlan | null>
  report(r: LayoutReport): void
  settingsChanged(): void
  snapshotNow(): void          // síncrono: para la caída de la interfaz
  freeze(empty: boolean): void // síncrono: al cerrar la ventana
  dispose(): void
}
```

- [ ] **Step 1: Escribir las pruebas que fallan**

`photoOf`:
- conserva el orden y la marca `active`, y descarta `id`, `running` y `resumeHint`;
- `claude` toma la sesión encontrada, o si no la hay el `resumeHint`;
- con `resume: false`, `claude` es siempre `null`.

`planRestore`, con `home = '/home'`:
- consola con Claude cuya `claude.cwd` existe → `cwd = claude.cwd`, `resume = sessionId`, `missing = null`;
- `claude.cwd` no existe pero `cwd` sí → `cwd`, `resume: null`, `missing = claude.cwd`;
- no existe ninguna → `'/home'`, `resume: null`, `missing` = la carpeta de la sesión;
- consola sin Claude cuya `cwd` no existe → `'/home'` y `missing = cwd`;
- consola con `cwd: null` → `'/home'` y `missing: null`;
- con `resume: false`, ninguna consola lleva `resume`, y la carpeta es la `cwd` de la consola;
- un editor cuyo `root + '/' + rel` no está en `files` se descarta;
- si se descartó la pestaña activa, queda activa la que ocupa su lugar: la del mismo índice, o la última;
- sin pestañas resultantes → `null`.

`writeJsonAtomicSync`: escribe el mismo texto que `writeJsonAtomic` y no deja `.tmp`.

`LayoutStore`, con una carpeta temporal, `setTimer` falso manual y `lookup` y `lookupSync` falsos:
- `report` y luego vencer el temporizador de 500 ms → escribe `{ version: 1, tabs, colors }`;
- un segundo informe igual no vuelve a escribir;
- con una consola `running: true` se programa una nueva búsqueda a los 15 000 ms. Sin consolas en curso, no;
- `freeze(false)` busca con `lookupSync`, escribe de forma síncrona e ignora los `report` siguientes;
- `freeze(true)` deja `tabs: []`;
- **(Review Focus 1)** `freeze(false)` y `snapshotNow()` sin ningún `report` previo dejan el archivo cargado tal cual;
- **(Review Focus 3)** un `consolas.json` de más de 1 MB se aparta como `.bak` (comportamiento de `readJson`) y `plan()` devuelve `null`;
- con `reopen: false`:
  - `report` no escribe;
  - `settingsChanged()` borra el archivo;
  - `plan()` devuelve `null`;
- al volver a `reopen: true`, `settingsChanged()` escribe de inmediato el último informe;
- con `resume: false` no se llama a `lookup`, y el archivo no lleva sesiones;
- pasar `resume` a `false` y llamar a `settingsChanged()` reescribe el archivo de inmediato sin sesiones;
- un `consolas.json` con JSON roto → `plan()` devuelve `null`;
- `snapshotNow()` escribe y después sigue aceptando informes (la interfaz recargada informa de nuevo);
- `plan()` usa `isDir` e `isFile` y devuelve lo de `planRestore`;
- después de `snapshotNow()`, `plan()` usa esa foto y no la que estaba en el disco al arrancar.

- [ ] **Step 2: Correrlas y ver que fallan**

Run: `npm test -- tests/unit/layoutPlan.test.ts tests/unit/LayoutStore.test.ts tests/unit/jsonFile.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar**

- `LayoutStore` guarda en memoria el último informe y la última foto (la cargada al arrancar o la última escrita).
- La escritura asíncrona va en cadena, de a una, como en `SettingsStore`.
- `freeze` y `snapshotNow` cancelan los temporizadores pendientes antes de escribir de forma síncrona.
- `dispose` cancela todo.
- `isDir` e `isFile` se consultan en paralelo, con las rutas sin repetir.

- [ ] **Step 4: Correr las pruebas y ver que pasan**

Run: `npm test -- tests/unit/layoutPlan.test.ts tests/unit/LayoutStore.test.ts tests/unit/jsonFile.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/main/restore/layoutPlan.ts src/main/restore/LayoutStore.ts src/main/store/jsonFile.ts tests/unit/layoutPlan.test.ts tests/unit/LayoutStore.test.ts tests/unit/jsonFile.test.ts
git commit -m "feat: la foto de las pestañas en consolas.json y el plan para restaurarla"
```

---

### Task 4: El proceso principal: IPC, cierre, caída y ajustes

**Files:**
- Modify: `src/main/ipc.ts` (agregar `registerLayoutIpc`)
- Modify: `src/shared/api.ts` (agregar `TermiaLayoutApi` y `layout` en `TermiaApi`)
- Modify: `src/preload/index.ts`
- Modify: `src/main/index.ts`
- Modify: `src/main/rendererCrash.ts` (agregar `saveLayout` a `RendererGoneDeps`)
- Test: `tests/unit/rendererCrash.test.ts`

**Interfaces:**
- Consumes: `LayoutStore` (Task 3); `lookupSessions` y `lookupSessionsSync` (Task 2); `asLayoutReport` (Task 1).
- Produces:

```ts
// src/shared/api.ts
export interface TermiaLayoutApi {
  // El plan para restaurar al abrir; null si no hay nada que reabrir o «Reabrir» está apagado.
  get(): Promise<RestorePlan | null>
  // La disposición actual de las pestañas (una vía).
  report(r: LayoutReport): void
}
// Canales: 'layout:get' (handle) y 'layout:report' (on).
```

- [ ] **Step 1: Escribir la prueba que falla**

En `tests/unit/rendererCrash.test.ts`: ante una caída (`reason: 'crashed'`), `saveLayout` se llama antes que `disposeConsoles`. Se registra el orden de las llamadas en un arreglo, y se espera `['saveLayout', 'disposeConsoles', …]`. Con `'clean-exit'` no se llama.

- [ ] **Step 2: Correrla y ver que falla**

Run: `npm test -- tests/unit/rendererCrash.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar el cableado**

- `rendererCrash.ts` llama a `deps.saveLayout()` primero.
- En `index.ts`, después de `settingsStore.load()`:
  - se crea `LayoutStore` con:
    - `file: join(app.getPath('userData'), 'consolas.json')`;
    - `home: homedir()`;
    - `options` desde `settingsStore.current()`, así: `{ reopen: s.reopenConsoles, resume: s.resumeClaude }`;
    - `shellPids: () => ptyManager.shellPids()`;
    - `lookup` y `lookupSync` de la Task 2, con `sessionsDir: join(homedir(), '.claude', 'sessions')` y `projectsDir: join(homedir(), '.claude', 'projects')`;
    - `ps` con `runCommand('/bin/ps', ['-A', '-o', 'pid=,ppid='], { timeoutMs: 2000 })`, que devuelve `null` si no terminó con 0;
    - `psSync` con `execFileSync` y `timeout: 1000`;
    - `isDir` con `resolveCwd`, igual que `pty:spawn`;
  - `await layoutStore.load()` va antes de crear la ventana;
  - se registra `registerLayoutIpc(layoutStore, isTrusted)`.
- En el `onChange` de `settingsStore` se agrega `layoutStore.settingsChanged()`.
- El manejador `close` de la ventana:
  - si `closingWithoutTabs`, llama a `layoutStore.freeze(true)` y sigue;
  - si no, cuando el cierre sigue adelante (sin diálogo, o con «Salir»), llama a `layoutStore.freeze(false)`;
  - si el usuario cancela, no llama a nada.
- `watchRendererCrash` le pasa `saveLayout: () => layoutStore.snapshotNow()`.
- `app.on('will-quit', () => layoutStore.dispose())`.

- [ ] **Step 4: Correr las pruebas y los tipos**

Run: `npm test -- tests/unit/rendererCrash.test.ts && npm run typecheck`
Expected: PASS, sin errores de tipos.

- [ ] **Step 5: Commit**

```bash
git add src/main/ipc.ts src/shared/api.ts src/preload/index.ts src/main/index.ts src/main/rendererCrash.ts tests/unit/rendererCrash.test.ts
git commit -m "feat: el proceso principal guarda la foto al cerrar y al caerse la interfaz"
```

---

### Task 5: La interfaz: restaurar, informar y los interruptores

**Files:**
- Create: `src/renderer/src/state/layoutReport.ts`
- Modify: `src/renderer/src/state/store.ts` (`restoreLayout`, las pistas de Claude retomado e informar la disposición)
- Modify: `src/renderer/src/terminal/registry.ts` (agregar `setIntro`)
- Modify: `src/renderer/src/App.tsx` (el arranque)
- Modify: `src/renderer/src/components/settings/SettingsView.tsx` (los dos interruptores)
- Test: `tests/unit/layoutReport.test.ts`, `tests/unit/store.test.ts`

**Interfaces:**
- Consumes: `window.termia.layout` (Task 4); `RestorePlan`, `LayoutReport` y `ClaudeResume` (Task 1).
- Produces:

```ts
// layoutReport.ts
export function layoutReportOf(s: AppState, hints: ReadonlyMap<ConsoleId, ClaudeResume>): LayoutReport

// store.ts (en appStore)
restoreLayout(plan: RestorePlan): Promise<void>
startLayoutReporting(): void

// registry.ts
export function setIntro(id: ConsoleId, text: string): void
```

- [ ] **Step 1: Escribir las pruebas que fallan**

`layoutReportOf`:
- sigue el orden de `tabOrder`;
- marca `active` según la pestaña activa: la consola activa, el editor activo o Configuración;
- omite las consolas en fase `exited`;
- `running = isBusy(c)`;
- `name = c.manualName`;
- `colors = s.projectColors`;
- `resumeHint` sale del mapa de pistas.

`appStore.restoreLayout` (en `store.test.ts`, con el `fakeTermia` existente):
- con un plan [consola A en `/a`, editor `/r` + `x.ts`, Configuración, consola B en `/b` fijada, con nombre «api» y activa]:
  - `pty.spawn` recibe `cwd: '/a'` y `cwd: '/b'`;
  - `tabOrder` es [B, A, editor, Configuración], porque la fijada va al principio, como en `togglePin`;
  - `activeId` es B;
  - B tiene `pinned: true` y `manualName: 'api'`;
- aunque el spawn de A tarde más que el de B, el orden de la tira es el del plan;
- una consola con `resume: '<uuid>'` escribe `claude --resume <uuid>\r` en su primer `promptStart` (`pty.write`);
- con `resume: 'no-es-uuid'` no escribe nada;
- si falla el spawn de la consola activa, queda activa la que ocupa su lugar;
- si fallan todos los spawn y no hay editores ni Configuración, se llama a `addConsole()` sin carpeta;
- `missing: '/viejo'` llama a `setIntro(id, …)` con un texto que contiene `/viejo`;
- la pista de una consola retomada aparece en el informe hasta el primer `commandEnd` posterior a un `commandStart` de esa consola, y después desaparece;
- con `plan.colors = { '/a': <un color de la paleta distinto del que daría el hash> }`, una vez que la consola en `/a` informa su carpeta y se resuelve su proyecto (`root: '/a'`), `projectColors['/a']` es ese color;
- `startLayoutReporting()`:
  - manda un informe al llamarse;
  - manda otro cuando cambia algo que va en el informe;
  - no manda nada si el informe es igual al anterior;
  - mientras corre `restoreLayout` no manda nada.

- [ ] **Step 2: Correrlas y ver que fallan**

Run: `npm test -- tests/unit/layoutReport.test.ts tests/unit/store.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar**

- `restoreLayout`:
  - lanza todos los `pty.spawn` en paralelo (`Promise.allSettled`) y arma el estado en un solo `setState`;
  - antes, siembra `colorMemory` con `plan.colors`, para que `withProjectColors` devuelva los mismos colores;
  - los editores reciben ids nuevos (`editor-${++editorSeq}`) con `dirty: false`;
  - el `claude --resume` usa `pendingCommands`, igual que `resumeSession`;
  - las pistas viven en un `Map<ConsoleId, ClaudeResume>` del módulo. Se borran en el primer `commandEnd` que sigue a un `commandStart` de esa consola, y en `removeConsole`.
- `startLayoutReporting` se suscribe al store y manda `window.termia.layout.report(r)` cuando `JSON.stringify(r)` cambia. Mientras `restoring` es verdadero, no manda.
- `setIntro` guarda un texto que `attachTerminal` escribe con `term.write` antes de la salida pendiente del PTY. Va directo a la terminal, no por el `writer`, para no alterar el control de flujo.
  - El texto es `\x1b[2m[La carpeta <ruta> ya no existe: la consola abrió en <donde>.]\x1b[0m\r\n`.
  - `<ruta>` se muestra con `~` en lugar de la carpeta personal (`window.termia.config.home`).
- En el arranque de `App.tsx`:
  - pide los ajustes;
  - si `settings.reopenConsoles`, pide `window.termia.layout.get()`;
  - con un plan, `restoreLayout(plan)`. Si no hay plan o algo falla, `addConsole()`;
  - al final, `startLayoutReporting()`.
- `SettingsView`, sección «Al cerrar y abrir», después de «Abrir TermIA al iniciar sesión en la Mac»:
  - `SwitchRow` `reopenConsoles`, con el texto «Reabrir las consolas al volver a abrir TermIA» y la ayuda «Vuelven las mismas pestañas, en sus carpetas. Apagado, TermIA no guarda nada y borra lo guardado.»;
  - `SwitchRow` `resumeClaude`, con el texto «Retomar las sesiones de Claude» y la ayuda «Donde corría Claude al cerrar, la consola escribe sola claude --resume.», con `disabled={!s.reopenConsoles}` e `indent`.

- [ ] **Step 4: Correr las pruebas, los tipos y la suite unitaria completa**

Run: `npm test && npm run typecheck`
Expected: todas pasan (1104 de antes más las nuevas), sin errores de tipos.

- [ ] **Step 5: Commit**

```bash
git add src/renderer/src/state/layoutReport.ts src/renderer/src/state/store.ts src/renderer/src/terminal/registry.ts src/renderer/src/App.tsx src/renderer/src/components/settings/SettingsView.tsx tests/unit/layoutReport.test.ts tests/unit/store.test.ts
git commit -m "feat: al abrir, TermIA restaura sus pestañas y retoma Claude; dos interruptores en Configuración"
```

---

### Task 6: Pruebas de punta a punta

**Files:**
- Create: `tests/e2e/restore.spec.ts`
- Create: `tests/e2e/fixtures/fake-claude-session.sh`
- Modify: `tests/e2e/helpers.ts` (agregar `quitApp`)
- Modify, si hace falta: `tests/e2e/settings.spec.ts`, `tests/e2e/consoleMenu.spec.ts`, `tests/e2e/crash.spec.ts`

**Interfaces:**
- Consumes: todo lo anterior, por la app compilada.
- Produces: `quitApp(app: ElectronApplication): Promise<void>` en `helpers.ts`. Responde «Salir» al diálogo de comandos en curso (como `answerQuitDialog(app, 0)` en `quit.spec.ts`), llama a `app.quit()` y espera el evento `close`. A diferencia de `closeApp`, que destruye la ventana sin pasar por su cierre, este sí fija la foto.

- [ ] **Step 1: El `claude` falso**

`fake-claude-session.sh` (sh):
- anota sus argumentos en `$HOME/claude-args.txt`;
- sin argumentos, crea la sesión `11111111-2222-4333-8444-555555555555`:
  - escribe `$HOME/.claude/sessions/$$.json` con `pid`, `sessionId`, `cwd` (`$PWD`) y `kind: "interactive"`;
  - escribe la transcripción en `$HOME/.claude/projects/<$PWD con todo lo que no es letra o número cambiado por «-»>/<id>.jsonl`;
- después hace `exec sleep 600`, que conserva el pid.

Cada prueba que lo usa escribe en `<home>/.zshrc` la función `claude() { "<ruta absoluta del fixture>" "$@"; }`.

- [ ] **Step 2: Escribir las pruebas**

Todas van en `restore.spec.ts`. Cierran con `quitApp` y reabren con `launchApp({ dirs })`.

1. «vuelven las pestañas en su orden, con nombre, fijada, archivo y la activa»:
   - prepara `~/uno` y `~/dos/notas.txt`;
   - consola 1 en `~/uno`, renombrada «api» y fijada;
   - consola 2 en `~/dos`, con `notas.txt` abierto desde el explorador;
   - deja activa la consola 2, sale y reabre;
   - la tira tiene «api» (fijada), la de `dos` y `notas.txt`, y la activa es la de `dos`.
2. «donde corría Claude, la consola vuelve con claude --resume» (**Review Focus 2**):
   - usa la carpeta `~/Mis cosas/año`, entra con `claude` y espera a que exista el archivo de sesión;
   - sale, con el diálogo respondido «Salir», y reabre;
   - la consola muestra `claude --resume 11111111-2222-4333-8444-555555555555`, y `claude-args.txt` termina con `--resume 11111111-…`.
3. «con Retomar apagado, vuelve la consola sin claude --resume»: lo mismo, apagando el interruptor antes de salir.
4. «con Reabrir apagado, arranca con una consola en ~ y no queda consolas.json».
5. «una carpeta borrada abre en ~ con el aviso»:
   - consola en `~/borrame`; sale, borra la carpeta y reabre;
   - la pestaña dice `~ · zsh` y la consola muestra «[La carpeta ~/borrame ya no existe».
6. «tras una caída de la interfaz vuelven las consolas»:
   - dos consolas en `~/uno` y `~/dos`, y `forcefullyCrashRenderer()` como en `crash.spec.ts`;
   - la ventana recargada tiene dos pestañas, con `uno` y `dos`.
7. **(Review Focus 5)** «cancelar el diálogo de salida no fija la foto»:
   - consola en `~/uno` con `sleep 30` y diálogo respondido «Cancelar»;
   - Ctrl-C, `cd ~/dos`, y sale con `quitApp`;
   - al reabrir, la consola está en `dos`.

- [ ] **Step 3: Compilar y correr**

Avisarle antes al usuario que se abren ventanas de prueba.
Run: `npm run build && ./node_modules/.bin/playwright test tests/e2e/restore.spec.ts`
Expected: 7 passed.

- [ ] **Step 4: Correr las pruebas que reabren TermIA y la de la caída**

Run: `./node_modules/.bin/playwright test tests/e2e/settings.spec.ts tests/e2e/consoleMenu.spec.ts tests/e2e/crash.spec.ts tests/e2e/quit.spec.ts`
Expected: todas pasan.

Si alguna falla porque ahora vuelven las consolas, se ajusta lo que espera al comportamiento nuevo, sin apagar «Reabrir».

- [ ] **Step 5: La suite de punta a punta completa**

Run: `./node_modules/.bin/playwright test`
Expected: todas pasan (176 de antes más las 7 nuevas).

Las de arrastre pueden fallar si se mueve el mouse real. Se repiten solas antes de darlas por rotas.

- [ ] **Step 6: Commit**

```bash
git add tests/e2e/restore.spec.ts tests/e2e/fixtures/fake-claude-session.sh tests/e2e/helpers.ts tests/e2e/settings.spec.ts tests/e2e/consoleMenu.spec.ts tests/e2e/crash.spec.ts
git commit -m "test: reabrir las consolas, retomar Claude, carpetas borradas, caída y cierre cancelado"
```
