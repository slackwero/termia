# Panel de herramientas: plan de implementación

> **Para quien ejecute:** SUB-SKILL OBLIGATORIA: usar superpowers:subagent-driven-development (recomendada) o superpowers:executing-plans para implementar este plan tarea por tarea. Los pasos usan casillas (`- [ ]`) para el seguimiento.

**Objetivo:** un panel de herramientas con explorador del proyecto, editor CodeMirror en pestañas junto a las consolas y búsqueda global con ripgrep.

**Arquitectura:**
- **Proceso principal:** todo el acceso a disco (listar, leer, escribir, vigilar, buscar), restringido a raíces permitidas que él mismo calcula a partir de las shells vivas.
- **Interfaz:** el árbol, la búsqueda y los editores. Mezcla pestañas de consola y de editor en el store, que hoy solo conoce consolas.
- **Editores:** un `EditorView` por pestaña, montado y oculto mientras no está activo, como las consolas.

**Stack:**
- Electron 45, React 19, TypeScript 7, Vite 8, vitest 4 y Playwright 1.65;
- CodeMirror 6;
- `@vscode/ripgrep` 1.18.0.

**Spec:** `docs/superpowers/specs/2026-11-22-panel-de-herramientas-design.md` (aprobado el 2026-11-22).

## Restricciones globales

- Todo texto visible, comentario y commit va en español con ortografía completa. Cada commit termina con una línea en blanco y `Claude-Session: https://claude.ai/code/session_01Lq6JSGJeaQQwMXDVnXYPSz`.
- **Repo tratado como público.** Antes de cada commit, el grep de nombres prohibidos (está en las notas privadas del proyecto, que no se publican) debe salir vacío. Se corre sobre lo que se va a commitear, incluidos los archivos nuevos: `git grep` no ve los archivos que todavía no están en git, así que se agregan antes de correrlo.
- **Versiones exactas, sin `^`:**
  - `dependencies`: `@vscode/ripgrep` `1.18.0`. Es la única dependencia de ejecución nueva.
  - `devDependencies`, que Vite empaqueta:
    - `@codemirror/state` `6.7.6`
    - `@codemirror/view` `6.43.15`
    - `@codemirror/commands` `6.11.1`
    - `@codemirror/language` `6.13.1`
    - `@codemirror/search` `6.7.2`
    - `@codemirror/lang-javascript` `6.2.5`
    - `@codemirror/lang-json` `6.0.2`
    - `@codemirror/lang-markdown` `6.5.2`
    - `@codemirror/lang-css` `6.3.1`
    - `@codemirror/lang-html` `6.4.12`
    - `@codemirror/lang-python` `6.2.1`
    - `@codemirror/lang-yaml` `6.1.3`
    - `@codemirror/legacy-modes` `6.5.5`
    - `@lezer/highlight` `1.2.5`
- La política de seguridad de `src/renderer/index.html` no cambia.
- Toda entrada de IPC se valida en `src/main/validate.ts`. Un valor inválido lanza `InvalidInputError`, sin tumbar el proceso principal.
- La interfaz nunca recibe contenido fuera de una raíz permitida. El proceso principal no le cree las raíces a la interfaz: las comprueba contra las shells vivas.
- **Pruebas:** solo directorios temporales (`mkdtempSync`). Nunca carpetas del usuario, su Llavero ni su historial.
- **Comandos:**
  - `npm run typecheck`
  - unitarias: `npx vitest run --config vitest.config.ts [archivo]`
  - integración: `npm run test:integration`
  - e2e: `npm run build && npx playwright test tests/e2e/<spec>.spec.ts`
  - empaquetadas: `npm run test:packaged`
- Las suites existentes siguen en verde al cerrar cada tarea: hoy son 638 unitarias, 137 de integración y 64 e2e.

## Foco de revisión

Lo que el spec implica y ninguna prueba ejercita por sí sola, de más a menos probable. Cada línea ya tiene su prueba en la tarea indicada.

1. **Guardar sin editar devuelve el archivo idéntico byte a byte:** CRLF, sin salto final, BOM y permisos `755`. Lo cubre la Tarea 2 (`textFormat`) y la Tarea 8 (e2e).
2. **Nombres raros en el árbol y en "Escribir la ruta en la consola":** espacios, eñes, comillas simples y dobles, `$` y un salto de línea dentro del nombre. Lo cubre la Tarea 7 (e2e).
3. **Claude escribe el archivo entre la última lectura y ⌘S.** El hash se comprueba en el momento de escribir, no antes. Lo cubre la Tarea 2 (integración).
4. **Una carpeta con 5000 entradas desplegada.** La interfaz debe seguir respondiendo y la lista dibujarse por partes. Lo cubre la Tarea 7 (e2e con tiempo máximo).
5. **Enlaces simbólicos:** uno hacia fuera de la raíz, un bucle (`a → b → a`) y uno roto. Ninguno se abre ni cuelga el árbol. Lo cubren la Tarea 1 (unitaria) y la Tarea 2 (integración).

---

### Tarea 1: raíces permitidas y rutas seguras

**Archivos:**
- Crear: `src/shared/rootRules.ts`, `src/main/files/paths.ts`, `src/main/files/RootRegistry.ts`
- Prueba: `tests/unit/filePaths.test.ts`, `tests/unit/RootRegistry.test.ts`

**Interfaces:**
- Produce:
  - `isTooBroad(root: string, home: string): boolean`, en `src/shared/rootRules.ts`, porque lo usan el proceso principal y la interfaz. Es verdadero para `/`, `home`, cualquier antecesor de `home` y todo lo que esté bajo `home/Library`.
  - `resolveInside(root: string, rel: string): Promise<{ abs: string; real: string } | null>`.
    - Normaliza la ruta.
    - Rechaza una ruta absoluta en `rel` y cualquier componente `..`.
    - Hace `realpath` del destino o, si no existe, de su carpeta.
    - Devuelve `null` si el real queda fuera de `realpath(root)`.
  - `class RootRegistry`:
    - constructor: `{ shellPids: () => Map<string, number>, shellCwds: (pids: number[]) => Promise<Map<number, string>>, projectRoot: (cwd: string) => Promise<string | null>, home: string, now?: () => number }`;
    - métodos:
      - `isAllowed(root: string): Promise<boolean>`;
      - `pin(root: string): void`;
      - `unpin(root: string): void`.
  - `lsofCwds(run: typeof runCommand, pids: number[]): Promise<Map<number, string>>` (en `RootRegistry.ts`). Usa `lsof -a -d cwd -p <pids separados por coma> -Fpn` y parsea líneas `p<pid>` / `n<ruta>`.

- [ ] **Paso 1: escribir las pruebas que fallan.**
  - `filePaths.test.ts`:
    - `isTooBroad('/', '/Users/u')` → `true`;
    - `'/Users'` → `true`;
    - `'/Users/u'` → `true`;
    - `'/Users/u/Library/Caches/x'` → `true`;
    - `'/Users/u/proyectos'` → `false`.
    - `resolveInside` sobre un temporal:
      - `'a/b.txt'` resuelve;
      - `'../x'`, `'/etc/passwd'` y `'a/../../x'` devuelven `null`;
      - un symlink `fuera → /tmp/otro` devuelve `null`;
      - un bucle `a → b → a` devuelve `null` sin colgarse;
      - un archivo nuevo en una carpeta existente resuelve.
  - `RootRegistry.test.ts`, con fakes:
    - el cwd de una shell viva está permitido, y también su raíz de proyecto;
    - una carpeta cualquiera no lo está;
    - `isTooBroad` gana siempre, aunque una shell esté en `~`;
    - `pin` permite y `unpin` vuelve a negar;
    - el resultado de `shellCwds` se cachea 2 s: se llama una vez para dos `isAllowed` seguidos.
  - `lsofCwds` parsea `p123\nfcwd\nn/Users/u/p\n`.
- [ ] **Paso 2:** `npx vitest run --config vitest.config.ts tests/unit/filePaths.test.ts tests/unit/RootRegistry.test.ts`. Esperado: FALLA, no existen los módulos.
- [ ] **Paso 3:** implementar `paths.ts` y `RootRegistry.ts` con las firmas de arriba. `projectRoot` lo provee `ProjectResolver` en el cableado de la Tarea 3.
- [ ] **Paso 4:** misma corrida. Esperado: PASA.
- [ ] **Paso 5:** commit `feat: raíces permitidas y rutas seguras para el panel de herramientas`.

### Tarea 2: listar, leer y guardar

**Archivos:**
- Crear:
  - `src/shared/files.ts` (tipos);
  - `src/shared/textFormat.ts`;
  - `src/main/files/FileService.ts`.
- Prueba:
  - `tests/unit/textFormat.test.ts`;
  - `tests/unit/FileService.test.ts`;
  - `tests/integration/files.test.ts`.

**Interfaces:**
- Consume: `resolveInside`, `RootRegistry.isAllowed` (Tarea 1).
- Produce, en `src/shared/files.ts`:
  ```ts
  export interface DirEntry { name: string; kind: 'dir' | 'file' | 'link-outside' | 'link-broken'; ignored: boolean }
  export type DirListing = { status: 'ok'; entries: DirEntry[] } | { status: 'not-allowed' } | { status: 'missing' }
  export type FileRead =
    | { status: 'ok'; text: string; hash: string }
    | { status: 'too-big'; size: number } | { status: 'binary' } | { status: 'missing' } | { status: 'not-allowed' }
  export type FileWrite = { status: 'saved'; hash: string } | { status: 'conflict'; diskHash: string | null } | { status: 'not-allowed' } | { status: 'error' }
  export const MAX_EDIT_BYTES = 2 * 1024 * 1024
  export function compareEntries(a: DirEntry, b: DirEntry): number // carpetas primero, luego localeCompare('es', { sensitivity: 'base' })
  ```
- Produce, en `src/shared/textFormat.ts`:
  - `splitFormat(raw: string): { text: string; eol: 'lf' | 'crlf'; finalNewline: boolean; bom: boolean }`. Devuelve el texto con LF y sin BOM, para CodeMirror.
  - `joinFormat(text: string, f: Omit<ReturnType<typeof splitFormat>, 'text'>): string`.
- Produce `class FileService`:
  - constructor: `{ roots: RootRegistry, gitIgnored: (root: string, names: string[]) => Promise<Set<string>> }`;
  - métodos:
    - `list(root, rel): Promise<DirListing>`;
    - `read(root, rel): Promise<FileRead>`;
    - `write(root, rel, text, expectedHash: string | null): Promise<FileWrite>`.
  - `expectedHash === null` significa "el archivo no debería existir". Se usa al recrear uno borrado.
- Produce `gitIgnoredNames(run, root, relDir, names)`. Usa `git -C <root> check-ignore -z --stdin`; fuera de un repo devuelve un conjunto vacío.

- [ ] **Paso 1: escribir las pruebas que fallan.**
  - `textFormat.test.ts`:
    - `joinFormat(splitFormat(x))` devuelve exactamente `x` para:
      - `'a\r\nb\r\n'`;
      - `'a\nb'`, sin salto final;
      - `'﻿a\n'`;
      - `''`;
      - `'\n'`.
    - Editar el texto LF y unir conserva CRLF.
  - `compareEntries`: `['b.txt', 'docs', '.git', 'A.md']` se ordena como `.git`, `docs`, `A.md`, `b.txt`.
  - `FileService.test.ts`, con un temporal real y `gitIgnored` falso:
    - **`list`:**
      - devuelve `ignored` según el fake;
      - marca `link-outside` y `link-broken`;
      - en una raíz no permitida devuelve `not-allowed`.
    - **`read`:**
      - con 2 MB + 1 byte devuelve `too-big`;
      - con un byte nulo en los primeros 8 KB devuelve `binary`;
      - con UTF-8 inválido (`Buffer.from([0xff, 0xfe, 0x41])`) devuelve `binary`.
    - **`write`:**
      - con el hash correcto guarda y conserva el modo `0o755`;
      - con un hash viejo devuelve `conflict` y no toca el disco;
      - con `null` sobre un archivo existente devuelve `conflict`;
      - deja escrito todo o nada: no quedan temporales en la carpeta.
  - `files.test.ts` (integración, git real):
    - `gitIgnoredNames` marca lo de `.gitignore`;
    - la escritura concurrente se detecta: otro escritor modifica entre `read` y `write`, y `write` con el hash leído da `conflict`.
- [ ] **Paso 2:** correr las unitarias y `npm run test:integration`. Esperado: FALLAN, no existen los módulos.
- [ ] **Paso 3:** implementar.
  - El hash es `sha256` en hexadecimal del contenido crudo.
  - `write` sigue este orden:
    1. lee el disco y compara su hash, justo antes de escribir;
    2. escribe en `.<nombre>.termia-<aleatorio>` en la misma carpeta, con el modo del original;
    3. renombra;
    4. si algo falla, borra el temporal.
  - Un symlink a un archivo dentro de la raíz se escribe en su destino real.
- [ ] **Paso 4:** las mismas corridas. Esperado: PASAN.
- [ ] **Paso 5:** commit `feat: el proceso principal lista, lee y guarda archivos del proyecto sin pisar cambios ajenos`.

### Tarea 3: vigilancia e IPC de archivos

**Archivos:**
- Crear: `src/main/files/FileWatcher.ts`, `src/main/files/ipc.ts`.
- Modificar:
  - `src/main/validate.ts`;
  - `src/shared/api.ts`;
  - `src/preload/index.ts`;
  - `src/main/index.ts` (cableado: `RootRegistry` con `ptyManager.shellPids()`, `lsofCwds` y `ProjectResolver`).
- Prueba:
  - `tests/unit/FileWatcher.test.ts`;
  - `tests/unit/validate.test.ts` (casos nuevos);
  - `tests/integration/files.test.ts` (casos nuevos).

**Interfaces:**
- Consume: `FileService`, `RootRegistry` (Tareas 1 y 2).
- Produce:
  - `class FileWatcher`:
    - constructor: `{ watch: typeof fs.watch, readHash: (root, rel) => Promise<string | null>, emit: (e: FilesChange) => void, debounceMs?: number }`;
    - método `set(desired: WatchSet): void`;
    - método `dispose(): void`.
  - En `src/shared/files.ts`:
    - `WatchSet = { root: string | null; dirs: string[]; files: Array<{ root: string; rel: string; hash: string | null }> }`;
    - `FilesChange = { root: string; rel: string; kind: 'dir' } | { root: string; rel: string; kind: 'file'; hash: string | null }`. Un `hash` `null` significa que se borró.
  - API en `window.termia.files`:
    - `list(root, rel)`;
    - `read(root, rel)`;
    - `write(root, rel, text, expectedHash)`;
    - `watch(set: WatchSet): void`;
    - `reveal(root, rel): void`;
    - `onChange(cb): Unsubscribe`.
  - Las raíces de `set.files` quedan fijadas en `RootRegistry` (`pin`) mientras estén en el conjunto.
  - Validadores nuevos:
    - `asRelPath` (string ≤ 4096, sin NUL);
    - `asRootPath` (= `asAbsolutePath`);
    - `asWatchSet` (≤ 500 carpetas, ≤ 100 archivos);
    - `asEditorText` (≤ 2 MB);
    - `asOptionalHash` (`/^[0-9a-f]{64}$/` o `null`).

- [ ] **Paso 1: escribir las pruebas que fallan.**
  - `FileWatcher.test.ts`, con un `watch` falso y relojes falsos:
    - tres eventos de una carpeta en 150 ms emiten un solo `{kind:'dir'}`;
    - un evento sin nombre de archivo también emite;
    - un evento de un archivo cuyo hash no cambió no emite: así guardar desde TermIA no recarga;
    - un hash `null` emite el borrado;
    - `set` con un conjunto menor cierra los watchers sobrantes;
    - `dispose` los cierra todos.
  - `validate.test.ts`:
    - `asRelPath('a\0b')` lanza;
    - un texto de 2 MB + 1 lanza;
    - un hash corto lanza.
  - Integración, `fs.watch` real: crear un archivo en una carpeta vigilada emite `dir` en menos de 1 s.
- [ ] **Paso 2:** correr. Esperado: FALLAN.
- [ ] **Paso 3:** implementar y cablear.
  - `reveal` usa `shell.showItemInFolder` sobre la ruta resuelta con `resolveInside`.
  - En `will-quit`, `fileWatcher.dispose()`.
- [ ] **Paso 4:** correr unitarias, integración y `npm run typecheck`. Esperado: PASAN.
- [ ] **Paso 5:** commit `feat: vigilancia de carpetas y archivos abiertos, y la API de archivos para la interfaz`.

### Tarea 4: búsqueda con ripgrep

**Archivos:**
- Modificar:
  - `package.json` (`@vscode/ripgrep` 1.18.0 en `dependencies`);
  - `electron-builder.yml` (`asarUnpack: node_modules/@vscode/ripgrep/bin/**`);
  - `src/shared/api.ts`;
  - `src/preload/index.ts`;
  - `src/main/validate.ts`;
  - `src/main/index.ts`.
- Crear:
  - `src/shared/search.ts`;
  - `src/main/search/rgArgs.ts`;
  - `src/main/search/rgJson.ts`;
  - `src/main/search/SearchService.ts`.
- Prueba:
  - `tests/unit/rgArgs.test.ts`;
  - `tests/unit/rgJson.test.ts`;
  - `tests/unit/SearchService.test.ts`;
  - `tests/integration/search.test.ts`.

**Interfaces:**
- Produce, en `src/shared/search.ts`:
  ```ts
  export interface SearchRequest { root: string; query: string; caseSensitive: boolean; regex: boolean }
  export interface SearchMatch { line: number; text: string; ranges: Array<[number, number]> } // ranges en unidades de JS (UTF-16) sobre text
  export interface SearchFile { rel: string; matches: SearchMatch[] }
  export type SearchResult =
    | { status: 'ok'; files: SearchFile[]; total: number; truncated: boolean }
    | { status: 'invalid-regex' } | { status: 'timeout' } | { status: 'no-rg' } | { status: 'canceled' } | { status: 'not-allowed' } | { status: 'too-broad' }
  export const MAX_MATCHES = 2000
  ```
- Produce:
  - `rgArgs(r: SearchRequest): string[]`:
    ```
    --json --hidden -g !.git --max-filesize 2M --max-columns 2000
      (caseSensitive ? -s : -i) (regex ? '' : -F) -e <query> -- .
    ```
    Se corre con `cwd` en la raíz, para que las rutas salgan relativas.
  - `parseRgJson(lines: string[], limit: number): { files: SearchFile[]; total: number; truncated: boolean }`.
    - Convierte los offsets en bytes de UTF-8 a índices de JS.
    - Recorta las líneas de más de 300 caracteres alrededor de la primera coincidencia, con `…` y rangos ajustados.
  - `class SearchService`:
    - constructor: `{ rgPath: string | null, roots: RootRegistry, home: string, spawn?: typeof child_process.spawn, timeoutMs?: number }`;
    - métodos:
      - `search(id: string, r: SearchRequest): Promise<SearchResult>`;
      - `cancel(id: string): void`;
      - `cancelAll(): void`.
  - API: `window.termia.search.start(id, req)` y `cancel(id)`.
  - `rgPath` sale de `require('@vscode/ripgrep').rgPath`, cambiando `app.asar` por `app.asar.unpacked`.

- [ ] **Paso 1: escribir las pruebas que fallan.**
  - **`rgArgs`:**
    - el texto `-rf` queda después de `-e`, sin interpretarse como opción;
    - sin regex aparece `-F`;
    - con Aa aparece `-s`.
  - **`parseRgJson`**, con líneas `--json` grabadas a mano:
    - una línea con `ñandú café` calcula bien los rangos después de los acentos;
    - 2001 coincidencias dan `truncated: true` y `total` ≥ 2001;
    - una línea de 5000 caracteres se recorta y el rango queda sobre la coincidencia.
  - **`SearchService`**, con un `spawn` falso:
    - un código 2 con `regex parse error` en stderr da `invalid-regex`;
    - pasados `timeoutMs`, mata el proceso y da `timeout`;
    - `cancel` mata el proceso y da `canceled`;
    - `rgPath: null` da `no-rg`;
    - una raíz no permitida da `not-allowed` y `isTooBroad` da `too-broad`, en ambos casos sin lanzar nada.
  - **Integración, con el binario real:**
    - un temporal con `.gitignore` (que ignora `dist/`) y un archivo oculto: lo de `dist/` no sale y el oculto sí;
    - `(foo` con regex da `invalid-regex`;
    - con `-F`, `(foo` encuentra el texto literal.
- [ ] **Paso 2:** `npm install` (descarga ripgrep) y correr. Esperado: FALLAN, no existen los módulos.
- [ ] **Paso 3:** implementar.
  - Entorno de `toolEnv.env()`.
  - Lectura de stdout por líneas: al pasar `MAX_MATCHES` se mata el proceso y se marca `truncated`.
  - En `will-quit`, `cancelAll()`.
- [ ] **Paso 4:** correr unitarias, integración y typecheck. Esperado: PASAN.
- [ ] **Paso 5:** commit `feat: búsqueda en el proyecto con ripgrep incluido en la app`.

### Tarea 5: pestañas de consola y de editor en el store

**Archivos:**
- Modificar:
  - `src/renderer/src/state/store.ts`;
  - `src/shared/types.ts` (`MenuAction`);
  - `src/main/menu.ts`;
  - `src/renderer/src/App.tsx` (`handleMenu`);
  - `src/main/ipc.ts`, `src/shared/api.ts` y `src/preload/index.ts` (`app:setDirtyCount`);
  - `src/main/index.ts` (diálogo de salida).
- Crear: `src/main/quitDialog.ts`.
- Prueba:
  - `tests/unit/store.test.ts` (casos nuevos);
  - `tests/unit/quitDialog.test.ts`;
  - `tests/e2e/consoles.spec.ts` (los atajos existentes siguen).

**Interfaces:**
- Produce, en el store:
  ```ts
  export type EditorId = string
  export interface EditorTab { id: EditorId; root: string; rel: string; dirty: boolean }
  export type TabRef = { kind: 'console'; id: ConsoleId } | { kind: 'editor'; id: EditorId }
  // AppState suma: editors: EditorTab[]; tabOrder: TabRef[]; activeEditorId: EditorId | null;
  //   toolsPanel: { visible: boolean; view: 'explorer' | 'search' }
  // activeId sigue siendo la última consola activa; con activeEditorId !== null, la pestaña activa es el editor.
  ```
- Métodos del store:
  - `openFile(root, rel, at?: { line: number; from?: number; to?: number }): EditorId`. Si el archivo ya está abierto, activa su pestaña.
  - `activateEditor(id)`.
  - `requestCloseEditor(id)`. Si `dirty`, deja `confirmCloseEditorId`.
  - `closeEditor(id)`.
  - `setEditorDirty(id, dirty)`.
  - `activateTabAt(index)`.
  - `cycleTab(delta: 1 | -1)`.
  - `toggleToolsPanel()`.
  - `showToolsView(v)`.
  - `panelRoot(): string | null`. Para un editor, su `root`; para una consola, `project?.root ?? cwd`.
- `MenuAction` suma (entre paréntesis, el id del ítem de menú, que usan las e2e con `clickMenu`):
  - `{ type: 'toggleToolsPanel' }`: menú Ver, `Alt+CmdOrCtrl+B`, "Panel de herramientas" (`toggle-tools-panel`);
  - `{ type: 'globalSearch' }`: Ver, `Shift+CmdOrCtrl+F`, "Buscar en el proyecto" (`global-search`);
  - `{ type: 'save' }`: menú nuevo **Archivo**, `CmdOrCtrl+S`, "Guardar" (`save`);
  - `closeConsole` pasa a llamarse en el menú "Cerrar pestaña".
- `quitMessage(busy: number, dirty: number): { message: string; detail: string } | null`. Con ambos en 0 devuelve `null`. Los textos son:
  - "Hay 1 comando en curso." o "Hay N comandos en curso.";
  - "1 archivo sin guardar." o "N archivos sin guardar.";
  - si hay ambos, van juntos.

  Los botones son "Salir sin guardar" (si hay archivos sin guardar) o "Salir", y "Cancelar".

- [ ] **Paso 1: escribir las pruebas que fallan.**
  - `store.test.ts`:
    - `openFile` agrega la pestaña a la derecha de la activa en `tabOrder` y la activa;
    - abrir el mismo archivo otra vez no duplica;
    - `activateTabAt(1)` recorre el orden mixto;
    - `cycleTab(-1)` da la vuelta;
    - con un editor activo, una consola que termina su Claude cuenta como no vista: `withActiveSeen` no la marca;
    - cerrar la consola activa con un editor a la derecha activa la vecina según `tabOrder`;
    - `requestCloseEditor` de un editor sucio no lo cierra y deja la confirmación;
    - `setDirtyCount` se informa al proceso principal cuando cambia.
  - `quitDialog.test.ts`: las tres combinaciones de textos y botones.
- [ ] **Paso 2:** correr. Esperado: FALLAN.
- [ ] **Paso 3:** implementar. `handleMenu` decide por la pestaña activa:
  - `closeConsole` cierra el editor o la consola;
  - `clear` y `explainError` no hacen nada con un editor activo;
  - `save` solo actúa con un editor activo.

  Los roles nativos de Editar no se tocan.
- [ ] **Paso 4:** unitarias, typecheck y `npm run build && npx playwright test tests/e2e/consoles.spec.ts tests/e2e/tabs.spec.ts`. Esperado: PASAN.
- [ ] **Paso 5:** commit `feat: el store mezcla pestañas de consola y de editor, y la salida avisa de archivos sin guardar`.

### Tarea 6: el panel, su botón y su borde

**Archivos:**
- Crear:
  - `src/renderer/src/components/tools/ToolsPanel.tsx`;
  - `src/renderer/src/state/panelWidth.ts` (o generalizar `sidebarWidth.ts`; ver Interfaces).
- Modificar:
  - `src/renderer/src/components/TopBar.tsx`;
  - `src/renderer/src/App.tsx`;
  - `src/renderer/src/components/SidebarResizer.tsx` (pasa a `PaneResizer`);
  - `src/renderer/src/styles.css`.
- Prueba:
  - `tests/unit/sidebarWidth.test.ts` (casos nuevos);
  - `tests/e2e/tools.spec.ts` (nuevo).

**Interfaces:**
- Produce:
  - `clampPaneWidths(sidebar: number | null, panel: number | null, windowWidth: number): { sidebar: number | null; panel: number | null }`. La consola conserva 360; el panel cede primero, hasta 240, y después la barra lateral, hasta 220. `null` significa oculto.
  - `PaneResizer` recibe `{ testId, label, min, max, initial, width, onChange }`.
  - El ancho del panel se guarda en `localStorage` con la clave `termia.toolsWidth`; el inicial es 320, el mínimo 240 y el máximo 640.
- `ToolsPanel` muestra, según `panelRoot()`:
  - `null`: "Esta consola todavía no informó su carpeta.";
  - una raíz demasiado amplia: "Abre una consola dentro de una carpeta de proyecto." El renderer calcula `isTooBroad` (de `src/shared/rootRules.ts`) con `window.termia.config.home`.

- [ ] **Paso 1: escribir las pruebas que fallan.**
  - `clampPaneWidths` con una ventana de 1100:
    - panel 640 y barra 280 → panel 412;
    - con una ventana de 700 → panel 240 y barra 220, y la consola queda por debajo de 360 solo si ya no hay forma; se documenta en la prueba.
  - `tools.spec.ts`:
    - el botón `toggle-tools` en la barra superior, a la derecha del de la barra lateral, tiene `aria-pressed`;
    - abre `[data-testid=tools-panel]` con las pestañas "Explorador" y "Búsqueda";
    - el ✕ lo cierra;
    - `clickMenu('toggle-tools-panel')` lo abre;
    - arrastrar `tools-resizer` +80 da 400 de ancho;
    - con la consola en `~` (la de arranque de las pruebas usa el `HOME` temporal) se ve "Abre una consola dentro de una carpeta de proyecto.";
    - tras `cd` a una subcarpeta de proyecto, ese mensaje desaparece.
- [ ] **Paso 2:** correr. Esperado: FALLAN.
- [ ] **Paso 3:** implementar. El panel va entre `SidebarResizer` y `<main>`, con su propio `PaneResizer`. El ícono es una llave y un destornillador cruzados. La pestaña elegida y la visibilidad viven en el store y se recuerdan en `localStorage` (`termia.toolsView`).
- [ ] **Paso 4:** unitarias y `npx playwright test tests/e2e/tools.spec.ts tests/e2e/views.spec.ts` tras el build. Esperado: PASAN.
- [ ] **Paso 5:** commit `feat: panel de herramientas con su botón, su atajo y su borde`.

### Tarea 7: el explorador

**Archivos:**
- Crear:
  - `src/renderer/src/components/tools/Explorer.tsx`;
  - `src/renderer/src/components/tools/fileIcons.tsx`;
  - `src/renderer/src/state/explorerState.ts`.
- Modificar: `src/renderer/src/styles.css`.
- Prueba:
  - `tests/unit/explorerState.test.ts`;
  - `tests/e2e/explorer.spec.ts`.

**Interfaces:**
- Consume:
  - `window.termia.files` (Tarea 3);
  - `openFile`, `panelRoot` y `activeEditorId` (Tarea 5);
  - `quoteForCd` de `src/shared/shellQuote.ts` para "Escribir la ruta en la consola". Si su nombre no sirve para rutas que no son carpetas, se agrega `quotePath` a ese archivo, con su prueba.
- Produce, en `explorerState.ts`:
  - `type TreeState = { root: string; expanded: Set<string>; entries: Map<string, DirEntry[]> }`, que se recuerda por raíz en un `Map` de módulo;
  - `visibleRows(s: TreeState): Array<{ rel: string; depth: number; entry: DirEntry }>`;
  - `watchSetFor(s: TreeState, editors: EditorTab[]): WatchSet`.

- [ ] **Paso 1: escribir las pruebas que fallan.**
  - `explorerState.test.ts`:
    - `visibleRows` respeta lo desplegado y la profundidad;
    - plegar una carpeta oculta sus hijos sin olvidar lo desplegado dentro;
    - `watchSetFor` incluye la raíz, las carpetas desplegadas y los archivos de los editores.
  - **`explorer.spec.ts`**, sobre un proyecto temporal con `git init`, `.gitignore` con `dist/`, `src/a.ts`, `README.md`, una carpeta con 5000 archivos, `con espacio y ñ 'comilla' \"doble\" $x.txt` y un symlink hacia `/tmp`:
    - **Orden y marcas:**
      - la raíz muestra `.git`, `dist`, `src`, `README.md` en ese orden;
      - `dist` va en cursiva (`data-ignored=true`);
      - el symlink está marcado y no abre nada.
    - **Desplegar y abrir:**
      - desplegar `src` muestra `a.ts`;
      - un clic en `a.ts` abre una pestaña de editor y la fila queda resaltada.
    - **Cambios desde la consola:** `touch src/b.ts` hace aparecer `b.ts` en menos de 1 s.
    - **Carpeta grande:** desplegar la de 5000 tarda menos de 2 s hasta ver la primera fila, y la consola sigue respondiendo (`echo ok` aparece).
    - **Clic derecho:**
      - "Escribir la ruta en la consola" sobre el archivo raro escribe en la consola una ruta que, completada con `ls ` delante y Enter, lista ese archivo;
      - "Copiar ruta relativa" deja `src/a.ts` en el portapapeles.
    - **Teclado:** ↓ ↓ → despliega y Enter abre.
    - **Por proyecto:** con `src` desplegado, abrir otra consola en un segundo proyecto temporal cambia el árbol; volver a la primera consola muestra `src` todavía desplegado.
- [ ] **Paso 2:** correr. Esperado: FALLAN.
- [ ] **Paso 3:** implementar.
  - **Filas:** las visibles se dibujan por ventanas, con alto fijo de fila y solo las que se ven más un margen, para que 5000 entradas no frenen.
  - **Datos y vigilancia:** se carga al desplegar. Se manda `files.watch(watchSetFor(…))` cada vez que cambian lo desplegado, los editores o la raíz. Un `onChange` de tipo `dir` vuelve a listar esa carpeta.
  - **Íconos:** carpeta abierta y cerrada, TS/JS, `{ }` para JSON, `M↓` para Markdown y genérico.
- [ ] **Paso 4:** unitarias y e2e de `explorer` y `tools`. Esperado: PASAN.
- [ ] **Paso 5:** commit `feat: explorador del proyecto con carga al desplegar, cambios en vivo y menú de ruta`.

### Tarea 8: el editor

**Archivos:**
- Modificar: `package.json` (paquetes de CodeMirror en `devDependencies`, versiones de las Restricciones globales).
- Crear:
  - `src/renderer/src/editor/EditorView.tsx`;
  - `src/renderer/src/editor/registry.ts`;
  - `src/renderer/src/editor/languages.ts`;
  - `src/renderer/src/editor/theme.ts`;
  - `src/renderer/src/components/EditorTabLabel.tsx`.
- Modificar:
  - `src/renderer/src/components/TabStrip.tsx` (dibuja `tabOrder`);
  - `src/renderer/src/App.tsx` (monta los editores junto a las consolas);
  - `src/renderer/src/components/StatusBar.tsx`;
  - `src/renderer/src/styles.css`.
- Prueba:
  - `tests/unit/languages.test.ts`;
  - `tests/e2e/editor.spec.ts`.

**Interfaces:**
- Consume: `files.read` y `files.write`, `splitFormat` y `joinFormat`, y el store de la Tarea 5.
- Produce:
  - `languageFor(fileName: string): 'typescript' | 'tsx' | 'javascript' | 'jsx' | 'json' | 'markdown' | 'css' | 'html' | 'python' | 'yaml' | 'shell' | 'text'`. Reconoce además `.zshrc` y `Dockerfile` como shell.
  - `registry`:
    - `getEditor(id)` → `{ view: EditorView; format; diskHash: string | null; keepMine: boolean }`;
    - `focusEditor(id)`.

- [ ] **Paso 1: escribir las pruebas que fallan.**
  - `languages.test.ts`: `a.tsx` → `tsx`, `x.yml` → `yaml`, `.zshrc` → `shell` y `LICENSE` → `text`.
  - **`editor.spec.ts`**, sobre un proyecto temporal:
    - **Abrir y guardar:**
      - abrir `a.ts` y escribir `const x = 1` marca la pestaña sucia (`data-dirty=true`);
      - ⌘S, por `clickMenu('save')`, la limpia y el disco tiene el texto nuevo.
    - **Formato del archivo:**
      - un archivo CRLF sin salto final, abierto y guardado sin cambios, queda idéntico byte a byte;
      - un script `755` conserva el modo tras guardar.
    - **Deshacer:** "Deshacer" del menú Editar deshace lo escrito en el editor.
    - **Cambiar de pestaña:** pasar a la consola y volver conserva el cursor (línea 3) y lo escrito sin guardar.
    - **Cerrar:**
      - ⌘W sobre un editor sucio pide confirmación con "Guardar", "No guardar" y "Cancelar";
      - "Cancelar" lo deja abierto.
    - **Archivos que no se editan:** un archivo de 3 MB muestra "Este archivo pesa más de 2 MB y no se edita en TermIA." con "Mostrar en Finder"; un binario muestra su propio aviso.
    - **Barra de estado:** con el editor activo muestra `src/a.ts` y `Ln 1, Col 12`.
    - **Atajos de la consola:** con la consola activa, ⌘F no abre nada del editor y lo escrito llega a la consola.
    - **Editor huérfano:** abrir `a.ts` desde una segunda consola del proyecto, cerrar esa consola y volver a la primera en `~` (fuera del proyecto). El editor sigue abierto, ⌘S guarda y el disco tiene el texto nuevo, porque la raíz queda fijada por el editor.
- [ ] **Paso 2:** `npm install` y correr. Esperado: FALLAN.
- [ ] **Paso 3:** implementar.
  - **Extensiones:**
    - `lineNumbers`, `history`, `drawSelection`, `allowMultipleSelections`, `bracketMatching`, `highlightActiveLine`, `search` con su keymap (⌘F, reemplazo e ir a línea);
    - `keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap, indentWithTab])`.
  - **Tema:** los colores de TermIA y la fuente `var(--font-mono)` de 13 px.
  - **Montaje:** cada `EditorView` se crea una vez por pestaña y se oculta con `display:none` cuando no está activa.
  - **Guardar:** `joinFormat(view.state.doc.toString(), format)` y `files.write(root, rel, text, keepMine ? diskHashConocido : diskHash)`.
- [ ] **Paso 4:** unitarias, typecheck y e2e de `editor`, `tools`, `consoles` y `tabs`. Esperado: PASAN.
- [ ] **Paso 5:** commit `feat: editor CodeMirror en pestañas, con guardado que conserva el formato del archivo`.

### Tarea 9: cambios desde fuera y conflictos

**Archivos:**
- Modificar: `src/renderer/src/editor/EditorView.tsx`, `src/renderer/src/styles.css`.
- Crear: `src/renderer/src/editor/reload.ts`.
- Prueba:
  - `tests/unit/editorReload.test.ts`;
  - `tests/e2e/editor.spec.ts` (casos nuevos).

**Interfaces:**
- Consume: `files.onChange` y `files.read` (Tarea 3), y el `registry` (Tarea 8).
- Produce:
  - `decideOnChange(s: { dirty: boolean; keepMine: boolean }, e: { hash: string | null }): 'reload' | 'banner-changed' | 'banner-deleted' | 'ignore'`;
  - `remapSelection(oldText, newText, sel)`. Lleva el cursor a la misma línea y columna, acotado al largo nuevo.

- [ ] **Paso 1: escribir las pruebas que fallan.**
  - `editorReload.test.ts`, la tabla de `decideOnChange`:
    - limpio y con hash → `reload`;
    - sucio y con hash → `banner-changed`;
    - borrado → `banner-deleted`;
    - `keepMine` con el mismo hash conocido → `ignore`.
  - `remapSelection` con el texto acortado.
  - `editor.spec.ts`:
    - **Recarga:** una pestaña limpia, cuando la consola hace `echo nuevo >> a.ts`, muestra `nuevo` en menos de 1 s y el cursor sigue en su línea.
    - **Aviso:** con la pestaña sucia y el mismo `echo`, aparece "Este archivo cambió en el disco." con "Recargar" y "Mantener el mío":
      - "Mantener el mío" seguido de ⌘S deja en el disco la versión del editor;
      - repetir con "Recargar" muestra la versión del disco y limpia la pestaña.
    - **Conflicto al guardar:** el archivo cambia por fuera justo antes de ⌘S, mientras el aviso todavía no llega; se simula con `files.write` en el mismo test. ⌘S muestra el aviso y no pisa.
    - **Borrado:** `rm a.ts` muestra "El archivo ya no existe."; después ⌘S lo vuelve a crear.
- [ ] **Paso 2:** correr. Esperado: FALLAN.
- [ ] **Paso 3:** implementar. El aviso es una franja sobre el editor, con `role="alert"`.
- [ ] **Paso 4:** unitarias y e2e de `editor`. Esperado: PASAN.
- [ ] **Paso 5:** commit `feat: el editor se recarga con cambios de fuera y nunca pisa en silencio`.

### Tarea 10: la búsqueda en el panel

**Archivos:**
- Crear: `src/renderer/src/components/tools/SearchView.tsx`.
- Modificar:
  - `src/renderer/src/components/tools/ToolsPanel.tsx`;
  - `src/renderer/src/App.tsx` (`globalSearch`);
  - `src/renderer/src/styles.css`.
- Prueba: `tests/e2e/search.spec.ts`.

**Interfaces:**
- Consume:
  - `window.termia.search` (Tarea 4);
  - `openFile(root, rel, { line, from, to })` (Tarea 5);
  - el `registry` de editores, para la selección del ⇧⌘F (Tarea 8).
- Produce: nada que otras tareas usen.

- [ ] **Paso 1: escribir la prueba que falla.** `search.spec.ts`, sobre un proyecto temporal con `.gitignore` (`dist/`), `src/a.ts` que contiene `Foo foo`, `dist/x.ts` con `foo` y `notas.md` con `(foo)`:
  - **Buscar:**
    - escribir `foo` muestra `src/a.ts (2)` y `notas.md (1)`, y no `dist/x.ts`;
    - con **Aa** queda `src/a.ts (1)`;
    - con **.\*** y `(foo` aparece "La expresión regular no es válida." bajo el campo, sin resultados viejos;
    - con **.\*** apagado, `(foo` encuentra `notas.md`.
  - **Abrir:** un clic en la coincidencia de `src/a.ts` línea 1 abre el editor con `foo` seleccionado.
  - **⇧⌘F:** por `clickMenu('global-search')`, con `Foo` seleccionado en el editor, abre el panel en Búsqueda con el campo en `Foo` y el foco ahí.
  - **Tope:** un proyecto con 2100 coincidencias dice "Se muestran las primeras 2000".
  - **Tipeo rápido:** escribir rápido `f`, `fo`, `foo` termina mostrando solo los resultados de `foo`, sin mezclar los de búsquedas canceladas.
  - **Cambio de proyecto:** con `foo` buscado, activar una consola de otro proyecto temporal deja `foo` en el campo y muestra los resultados de ese proyecto.
- [ ] **Paso 2:** correr tras el build. Esperado: FALLA.
- [ ] **Paso 3:** implementar.
  - **Ejecución:**
    - pausa de 250 ms tras cada tecla;
    - cada búsqueda lleva un id nuevo y cancela la anterior;
    - una respuesta con un id viejo se descarta.
  - **Resultados:**
    - agrupados y plegables;
    - el resaltado con `<mark>` sobre `ranges`, siempre como texto, sin HTML;
    - los estados `no-rg`, `timeout` y `too-broad` tienen sus textos fijos.
- [ ] **Paso 4:** e2e de `search`, `tools` y `editor`. Esperado: PASAN.
- [ ] **Paso 5:** commit `feat: búsqueda global en el panel, con mayúsculas, expresiones regulares y salto al resultado`.

### Tarea 11: empaquetado y documentación

**Archivos:**
- Modificar:
  - `tests/packaged/packaged.spec.ts` (o `checklist.spec.ts`);
  - `README.md`;
  - `docs/superpowers/specs/2026-11-22-panel-de-herramientas-design.md` (solo si algo cambió al construir).
- Prueba: `tests/packaged/packaged.spec.ts`.

- [ ] **Paso 1: escribir la prueba que falla.** En la app empaquetada:
  - abrir el panel sobre un proyecto temporal y buscar un texto muestra resultados, o sea que ripgrep corre desde `app.asar.unpacked` con la firma ad hoc;
  - abrir y guardar un archivo funciona.
- [ ] **Paso 2:** `npm run test:packaged`. Esperado: FALLA, falta la prueba o `asarUnpack`, según el orden en que se haya hecho.
- [ ] **Paso 3:** completar.
  - Revisar `electron-builder.yml`.
  - README:
    - una sección "Panel de herramientas" con el explorador, el editor (guardar, conflictos, límites) y la búsqueda;
    - los atajos ⌥⌘B, ⇧⌘F y ⌘S;
    - la regla de carpetas demasiado amplias;
    - que ripgrep viene incluido.
- [ ] **Paso 4:** suite completa: typecheck, unitarias, integración, `npm run test:e2e` y `npm run test:packaged`, más los fusibles (`TERMIA_RELEASE_DIR=… npx playwright test -c playwright.packaged.config.ts tests/packaged/fuses.spec.ts`). Esperado: todo en verde.
- [ ] **Paso 5:** commit `docs: el README explica el panel de herramientas y la app empaquetada busca con ripgrep`.
