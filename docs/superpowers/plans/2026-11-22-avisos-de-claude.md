# TermIA — Avisos de Claude Code: plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que cada pestaña muestre si su Claude Code está trabajando, te necesita, terminó o falló, y que avise con una notificación de macOS, un sonido y un número en el Dock cuando esa consola no está a la vista.

**Architecture:**
- La interfaz contesta la pregunta OSC 7501 de Claude Code y lee sus estados en `integration.ts`, con un lector aislado (`claudeStatus.ts`).
- El estado vive en `ConsoleState.claude`. Funciones puras deciden el indicador, si hay que avisar, el texto del aviso y la cuenta del Dock.
- El store usa esas funciones y le pide al proceso principal, por IPC, la notificación y el número del Dock. El proceso principal valida, limita la cantidad y muestra la notificación; el clic activa la consola.

**Tech Stack:** TypeScript, React, xterm.js 6, Electron 45 (`Notification`, `app.setBadgeCount`), Vitest y Playwright.

**Spec:** `docs/superpowers/specs/2026-11-22-avisos-de-claude-design.md`

## Global Constraints

- Rama `avisos-claude`, creada desde `secretos`.
- No se escribe en `~/.claude/settings.json` ni en `~/.claude.json`. No se usan hooks.
- **La pregunta:** `ESC ] 7501 ; ? BEL`. **La respuesta:** `\x1b]7501;?\x07`, enviada con `term.input(respuesta, false)` dentro del handler, para que llegue antes que la respuesta a DA1. La respuesta no despacha `userInput`.
- **Un estado:** `state=<estado>:app=claude-code[:id=…][:kind=…][:progress=…][:title=<base64>][:msg=<base64>]`.
  - `state` es `working`, `blocked`, `done`, `idle`, `error` o `clear`.
  - `kind` es `permission`, `question` o `auth`.
  - Solo se acepta `app=claude-code`.
- **Textos:** se les quitan los caracteres de control; el título se corta a 120 caracteres y el detalle a 300. Nunca se interpretan como HTML.
- **"A la vista":** la pestaña está activa y la ventana tiene el foco y no está minimizada.
- **Notificación:** al **pasar** a `blocked`, `done` o `error`, solo si la consola no está a la vista. Una `blocked` que sigue `blocked` no vuelve a notificar. Máximo una por consola cada 5 s y 6 por minuto en total; lo que se pasa se descarta.
- **Número del Dock:** consolas en `blocked`, más las que tienen `done` o `error` sin ver.
- **Textos fijos, tal cual.** `<p>` es el nombre del proyecto o, si no hay, el de la carpeta.

  | Dónde | Texto |
  |---|---|
  | Tooltip, `working` | `Claude está trabajando` (si hay detalle: `Claude está trabajando: <msg>`) |
  | Tooltip, `blocked` | `Claude te necesita: permiso`, `…: una pregunta` o `…: inicio de sesión` (si hay detalle: ` — <msg>`) |
  | Tooltip, `done` | `Claude terminó` (si hay detalle: `Claude terminó: <msg>`) |
  | Tooltip, `error` | `Claude tuvo un error` (si hay detalle: `Claude tuvo un error: <msg>`) |
  | Título de la notificación | `Claude te necesita · <p>`, `Claude terminó · <p>` o `Claude tuvo un error · <p>` |
  | Cuerpo de la notificación, `blocked` | `Pide permiso`, `Te hace una pregunta` o `Necesita que inicies sesión`, y si hay detalle, `: <msg>` |
  | Cuerpo de la notificación, `done` | el título de la sesión; si no hay, el detalle; si no hay ninguno, vacío |
  | Cuerpo de la notificación, `error` | el detalle |

- Colores: ámbar `#F2B366`; verde y rojo, los mismos de `.cmd-mark--ok` y `.cmd-mark--fail`; `working`, gris tenue.
- Repo público: sin datos personales. Revisar el diff antes de cada commit.
- Textos y comentarios en español con ortografía completa; identificadores de TypeScript en inglés.
- Los commits van en español, con prefijo convencional, y terminan con `Claude-Session: https://claude.ai/code/session_01Lq6JSGJeaQQwMXDVnXYPSz`.
- Las pruebas nunca ejecutan el `claude` real.
- Suites: `npm test`, `npm run test:integration`, `npm run test:e2e`, `npm run typecheck` y `TERMIA_RELEASE_DIR=release-next npm run test:packaged`.

## Review Focus

1. **Una secuencia 7501 rota o maliciosa:** base64 inválido, campos repetidos, texto enorme o con `\x1b[2J`. Se descarta o se limpia; nunca rompe la pestaña ni la notificación. Pruebas en la tarea 1.
2. **Muchos turnos cortos seguidos o un programa que repite `state=done`:** no más de una notificación cada 5 s por consola ni 6 por minuto. Prueba en la tarea 3.
3. **Claude sale de golpe (Ctrl-C) sin enviar `clear`:** al volver el prompt, el punto y el Dock se limpian. Prueba en la tarea 2.
4. **La ventana pierde el foco con un `done` sin ver en la pestaña activa:** al recuperarlo, el verde se apaga y el Dock baja. Prueba en la tarea 4.
5. **Dos sesiones en una consola:** un `clear` con otro `id` no borra el estado vivo. Prueba en la tarea 2.

---

## Mapa de archivos

```
src/renderer/src/terminal/claudeStatus.ts     nuevo: parseProgramStatus, PROBE_REPLY
src/renderer/src/terminal/integration.ts      handler de OSC 7501
src/renderer/src/state/claude.ts              nuevo: tipos y funciones puras (indicador, aviso, texto, Dock)
src/renderer/src/state/consoleState.ts        campo claude y eventos claudeStatus / claudeSeen
src/shared/naming.ts                          claudeTitle como actividad
src/renderer/src/state/store.ts               foco de la ventana, visto, avisos, número del Dock
src/renderer/src/App.tsx                      eventos de foco y onActivateConsole
src/renderer/src/components/TabStrip.tsx      el punto de estado
src/renderer/src/styles.css
src/shared/api.ts, src/preload/index.ts       app.notifyClaude, app.setAttentionCount, onActivateConsole
src/main/validate.ts                          asClaudeNotice
src/main/notify/ClaudeNotifier.ts             nuevo: límite y notificación
src/main/ipc.ts, src/main/index.ts            canales y Dock
tests/unit/claudeStatus.test.ts, tests/unit/claude.test.ts, tests/unit/ClaudeNotifier.test.ts
tests/unit/consoleState.test.ts, tests/unit/naming.test.ts, tests/unit/validate.test.ts, tests/unit/store.test.ts
tests/e2e/claude.spec.ts                      nuevo
README.md
```

---

### Task 1: Leer el protocolo

**Files:**
- Create: `src/renderer/src/terminal/claudeStatus.ts`
- Test: `tests/unit/claudeStatus.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type ClaudeRunState = 'working' | 'blocked' | 'done' | 'idle' | 'error'
  export type ClaudeBlockKind = 'permission' | 'question' | 'auth'
  export type ProgramStatus =
    | { state: ClaudeRunState; kind?: ClaudeBlockKind; title?: string; msg?: string; id?: string }
    | { state: 'clear'; id?: string }
  export const PROBE_REPLY = '\x1b]7501;?\x07'
  export function parseProgramStatus(data: string): ProgramStatus | null // data: lo que va después de "7501;"
  ```

- [ ] **Step 1: Pruebas que fallan** (`b64 = (s) => Buffer.from(s, 'utf8').toString('base64')`):

```ts
expect(parseProgramStatus(`state=blocked:app=claude-code:id=a1:kind=permission:msg=${b64('Bash(npm test)')}`))
  .toEqual({ state: 'blocked', kind: 'permission', msg: 'Bash(npm test)', id: 'a1' })
expect(parseProgramStatus(`state=done:app=claude-code:title=${b64('Secretos desde el Llavero')}`))
  .toEqual({ state: 'done', title: 'Secretos desde el Llavero' })
expect(parseProgramStatus('state=working:app=claude-code:progress=40')).toEqual({ state: 'working' })
expect(parseProgramStatus('state=clear')).toEqual({ state: 'clear' })
expect(parseProgramStatus('state=clear:id=a1')).toEqual({ state: 'clear', id: 'a1' })
expect(parseProgramStatus('state=idle:app=claude-code')).toEqual({ state: 'idle' })
expect(parseProgramStatus(`state=error:app=claude-code:msg=${b64('ñandú ✓')}`)).toEqual({ state: 'error', msg: 'ñandú ✓' })
// rechazos
expect(parseProgramStatus('?')).toBeNull()
expect(parseProgramStatus('state=working:app=otro')).toBeNull()
expect(parseProgramStatus('state=working')).toBeNull()                    // sin app
expect(parseProgramStatus('state=volando:app=claude-code')).toBeNull()
expect(parseProgramStatus('state=blocked:app=claude-code:kind=raro')).toBeNull()
expect(parseProgramStatus('state=done:app=claude-code:msg=%%%')).toBeNull() // base64 inválido
// limpieza
expect(parseProgramStatus(`state=done:app=claude-code:msg=${b64('a\x1b[2Jb\x07c')}`)).toEqual({ state: 'done', msg: 'a[2Jbc' })
expect((parseProgramStatus(`state=done:app=claude-code:title=${b64('x'.repeat(500))}`) as { title: string }).title).toHaveLength(120)
expect((parseProgramStatus(`state=done:app=claude-code:msg=${b64('y'.repeat(5000))}`) as { msg: string }).msg).toHaveLength(300)
```

- [ ] **Step 2:** Run: `npm test -- tests/unit/claudeStatus.test.ts` — Expected: FAIL, porque el módulo no existe.
- [ ] **Step 3: Implementar.**
  - Separar por `:` y luego por el primer `=`. Si una clave se repite, gana la primera.
  - Decodificar el base64 con `atob` (validando el alfabeto con `/^[A-Za-z0-9+/]*={0,2}$/`) y luego `TextDecoder('utf-8', { fatal: true })`.
  - Quitar `[\u0000-\u001f\u007f-\u009f]` y cortar por caracteres, no por bytes.
  - Un `id` solo pasa si cumple `^[A-Za-z0-9_.+-]{1,64}$`; si no, se omite.
- [ ] **Step 4:** Run: `npm test` — Expected: PASS.
- [ ] **Step 5: Commit** — `feat: lector del protocolo de estado de Claude Code (OSC 7501)`

---

### Task 2: El estado de Claude en la consola

**Files:**
- Create: `src/renderer/src/state/claude.ts`
- Modify: `src/renderer/src/state/consoleState.ts` y `src/shared/naming.ts`
- Test: `tests/unit/claude.test.ts`, `tests/unit/consoleState.test.ts` y `tests/unit/naming.test.ts`

**Interfaces:**
- Consumes: `ProgramStatus`, `ClaudeRunState` y `ClaudeBlockKind` (tarea 1).
- Produces:
  - En `claude.ts`:
    ```ts
    export interface ClaudeState { state: ClaudeRunState; kind?: ClaudeBlockKind; title?: string; msg?: string; id?: string; seen: boolean }
    export function nextClaude(prev: ClaudeState | null, s: ProgramStatus): ClaudeState | null
    export type ClaudeAlert = 'blocked' | 'done' | 'error'
    export function claudeAlert(prev: ClaudeState | null, next: ClaudeState | null, visible: boolean): ClaudeAlert | null
    export function claudeIndicator(c: ClaudeState | null): { state: 'working' | 'blocked' | 'done' | 'error'; label: string } | null
    export function claudeNotice(alert: ClaudeAlert, c: ClaudeState, place: string): { title: string; body: string }
    export function needsAttention(c: ClaudeState | null): boolean
    ```
  - En `ConsoleState`: el campo `claude: ClaudeState | null`, que empieza en `null`.
  - Los eventos `{ type: 'claudeStatus'; status: ProgramStatus }` y `{ type: 'claudeSeen' }`. `promptStart` y `exited` dejan `claude: null`.
  - En `TabNameInput`: `claudeTitle: string | null`. Si `phase === 'running'` y hay `claudeTitle`, la actividad es ese título.

Reglas de `nextClaude`, que salen del spec:
- `clear` con un `id` distinto del guardado deja todo como estaba (devuelve `prev`). Cualquier otro `clear` devuelve `null`.
- `idle` deja como está un `done` o un `error` sin ver.
- `title` e `id` se conservan del estado anterior si el nuevo no los trae.
- `seen` empieza en `false` para `done` y `error`, y en `true` para el resto.

- [ ] **Step 1: Pruebas que fallan.**

  - `nextClaude`: cada regla de arriba, con un caso por regla, más `blocked` → `working` → `done`.
  - `claudeAlert`:

    ```ts
    expect(claudeAlert(working, blocked, false)).toBe('blocked')
    expect(claudeAlert(blocked, blockedOtroDetalle, false)).toBeNull()
    expect(claudeAlert(working, done, true)).toBeNull()       // a la vista
    expect(claudeAlert(working, done, false)).toBe('done')
    expect(claudeAlert(null, error, false)).toBe('error')
    expect(claudeAlert(done, idle, false)).toBeNull()
    ```

  - `claudeIndicator` y `claudeNotice`: todos los textos de la tabla de Global Constraints, tal cual.
  - `needsAttention`: `blocked` → true; `done` sin ver → true; `done` visto → false; `working` → false.
  - Reducer:
    - `claudeStatus` aplica `nextClaude`.
    - `claudeSeen` marca `seen`.
    - **Review Focus 3:** `promptStart` con un `blocked` → `claude: null`.
    - `exited` → `null`, y una consola terminada ignora `claudeStatus`.
    - **Review Focus 5:** `clear` con `id=b` sobre un estado con `id=a` → no cambia.
  - `composeTabName({ …, phase: 'running', commandLine: 'claude', claudeTitle: 'Secretos' }).activity` → `'Secretos'`. Con `manualName`, manda el nombre manual.
- [ ] **Step 2:** Run: `npm test` — Expected: FAIL en las pruebas nuevas.
- [ ] **Step 3:** Implementar y pasar `claudeTitle: c.claude?.title ?? null` donde hoy se llama a `composeTabName` (`TabStrip.tsx`, y cualquier otro uso que muestre `grep -rn composeTabName src`).
- [ ] **Step 4:** Run: `npm test && npm run typecheck` — Expected: PASS.
- [ ] **Step 5: Commit** — `feat: estado de Claude Code en cada consola`

---

### Task 3: Notificaciones y Dock en el proceso principal

**Files:**
- Create: `src/main/notify/ClaudeNotifier.ts`
- Modify: `src/main/validate.ts`, `src/main/ipc.ts`, `src/main/index.ts`, `src/shared/api.ts` y `src/preload/index.ts`
- Test: `tests/unit/ClaudeNotifier.test.ts` y `tests/unit/validate.test.ts`

**Interfaces:**
- Produces:
  - En `src/shared/api.ts`:
    ```ts
    export interface ClaudeNoticeRequest { consoleId: string; alert: 'blocked' | 'done' | 'error'; title: string; body: string }
    ```
    `TermiaAppApi` suma `notifyClaude(n: ClaudeNoticeRequest): void` (canal `app:notifyClaude`) y `setAttentionCount(n: number): void` (canal `app:setAttentionCount`). `TermiaApi` suma `onActivateConsole(cb: (id: string) => void): Unsubscribe` (canal `app:activateConsole`).
  - `asClaudeNotice(x: unknown): ClaudeNoticeRequest` en `validate.ts`. Usa `asConsoleId`; `alert` debe ser uno de los tres; `title` y `body` deben ser strings, se limpian los caracteres de control y se cortan a 160 y 400. Si algo no cumple, lanza un error.
  - En `ClaudeNotifier.ts`:
    ```ts
    export class ClaudeNotifier {
      constructor(deps: { now: () => number; show: (n: ClaudeNoticeRequest, onClick: () => void) => void; activate: (consoleId: string) => void })
      notify(n: ClaudeNoticeRequest): boolean // false si el límite lo descartó
    }
    ```
  - En `index.ts`:
    - `show` crea `new Notification({ title, body, silent: false, sound })` con un sonido del sistema. Antes de escribirlo, consultar con Context7 cómo se nombra `sound` en macOS en Electron 45.
    - `activate` hace `mainWindow.show()`, `mainWindow.focus()` y `webContents.send('app:activateConsole', id)`.
    - `setAttentionCount` → `app.setBadgeCount(n)`.

- [ ] **Step 1: Pruebas que fallan.**

  - `ClaudeNotifier`, con un reloj falso:
    - Dos avisos de la misma consola con 1 s de diferencia → el segundo devuelve `false`.
    - A los 5 s, pasa.
    - Siete avisos de consolas distintas en 30 s → el séptimo devuelve `false`.
    - A los 61 s del primero, pasa.
    - Llamar al `onClick` que recibió `show` → `activate('c1')`.
  - `asClaudeNotice`:
    - Acepta un pedido válido.
    - Rechaza `alert: 'otro'`, un `consoleId` inválido y un `title` que no es string.
    - Limpia `'a\x1bb'` → `'ab'`.
    - Corta un `title` de 500 caracteres a 160.
- [ ] **Step 2:** Run: `npm test` — Expected: FAIL.
- [ ] **Step 3:** Implementar, registrar los canales en `registerAppIpc` (deps `notifyClaude` y `setAttentionCount`) y exponerlos en el preload.
- [ ] **Step 4:** Run: `npm test && npm run typecheck` — Expected: PASS.
- [ ] **Step 5: Commit** — `feat: notificaciones de macOS y número en el Dock para Claude Code`

---

### Task 4: Conectar la interfaz

**Files:**
- Modify:
  - `src/renderer/src/terminal/integration.ts`
  - `src/renderer/src/state/store.ts`
  - `src/renderer/src/App.tsx`
  - `src/renderer/src/components/TabStrip.tsx`
  - `src/renderer/src/styles.css`
  - `README.md`
- Test: `tests/unit/store.test.ts`, y `tests/e2e/claude.spec.ts` (nuevo)

**Interfaces:**
- Consumes: todo lo anterior.
- Produces:
  - `AppState.windowFocused: boolean`, que empieza en `document.hasFocus()`, y `appStore.setWindowFocused(focused: boolean)`.
  - `App.tsx` escucha `focus`/`blur` de `window` (el evento decide el valor) y `visibilitychange` (oculto → `false`). Cuando pasa a `true`, despacha `claudeSeen` a la consola activa. También se suscribe a `onActivateConsole` → `appStore.activate(id)`.
  - En `appStore.dispatch`, cuando el evento es `claudeStatus`:
    - Calcula `prev` y `next`, y `visible = id === activeId && windowFocused`.
    - Si está a la vista, despacha también `claudeSeen`.
    - Si `claudeAlert(prev, next, visible)` da algo, llama a `window.termia.app.notifyClaude({ consoleId: id, alert, ...claudeNotice(alert, next, place) })`. `place` es `c.project?.name` o el último tramo de `c.cwd`.
  - `activate(id)` con la ventana con foco despacha `claudeSeen` a esa consola.
  - `setState` llama a `window.termia.app.setAttentionCount(n)` cuando cambia la cantidad de consolas con `needsAttention`, igual que hoy con `setBusyCount`.
  - En `integration.ts`, el handler 7501:
    - Si `data === '?'`, responde con `term.input(PROBE_REPLY, false)`, marcando antes una bandera para que el listener de `onData` no despache `userInput`.
    - Si no, usa `parseProgramStatus`; con un resultado no nulo, despacha `{ type: 'claudeStatus', status }`.
  - En `TabStrip`, un `<span className="tab__claude tab__claude--<state>" data-testid="tab-claude" data-state=… title=… aria-label=…>`. Va justo después del cuadrito de color, solo si `claudeIndicator` no es `null`. `working` lleva una animación suave de opacidad, que respeta `prefers-reduced-motion`.

- [ ] **Step 1: Pruebas que fallan.**

  - `store.test.ts` (sumar `notifyClaude` y `setAttentionCount` al falso):
    - Un `claudeStatus` `blocked` en una consola inactiva → `notifyClaude` con `alert: 'blocked'` y `setAttentionCount(1)`.
    - En la consola activa con foco → sin `notifyClaude`, y un `done` nace visto.
    - **Review Focus 4:** con `done` sin ver en la consola activa sin foco, `setWindowFocused(true)` → `seen: true` y `setAttentionCount(0)`.
  - `tests/e2e/claude.spec.ts`. Antes de cada caso, se reemplaza el método que muestra las notificaciones para que solo las registre:

    ```ts
    app.evaluate(({ Notification }) => {
      (globalThis as any).__avisos = []
      Notification.prototype.show = function () {
        (globalThis as any).__avisos.push({ title: this.title, body: this.body })
      }
    })
    ```

    Los estados se mandan desde la consola con `printf '\e]7501;state=…:app=claude-code:…\a'`, usando `$(printf … | base64)` para `msg` y `title`.

    Casos:
    - La pregunta se contesta antes que DA1: `printf '\e]7501;?\a\e[c'; read -t 2 -s -r -d c r; print -r -- "R=${${r//$'\e'/<ESC>}//$'\a'/<BEL>}"` → la pantalla contiene `R=<ESC>]7501;?<BEL><ESC>[?`.
    - Con la ventana con foco (`win.evaluate(() => window.dispatchEvent(new Event('focus')))`), un `blocked` en la consola activa:
      - El punto queda `data-state="blocked"`, con el `title` `Claude te necesita: permiso — Bash(npm test)`.
      - El Dock da 1: `app.evaluate(({ app }) => app.getBadgeCount())`.
      - No hay avisos: `__avisos` vacío.
    - Con una segunda consola activa y otro `done` en la primera:
      - Se registra un aviso con el título `Claude terminó · <carpeta>`.
      - Al activar la primera pestaña, el punto desaparece y el Dock baja.
    - `state=clear` → sin punto y Dock en 0.
- [ ] **Step 2:** Run: `npm test && npm run test:e2e -- tests/e2e/claude.spec.ts` — Expected: FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4: README.** Agregar la sección "Avisos de Claude Code":
  - qué muestra la pestaña;
  - cuándo notifica;
  - que usa el protocolo de estado de Claude Code 2.1.295 o posterior, sin hooks;
  - que `CLAUDE_CODE_DISABLE_TERMINAL_TITLE=1` lo apaga;
  - que no funciona dentro de tmux;
  - que la primera notificación puede pedir permiso a macOS.
- [ ] **Step 5:** Run: `npm run typecheck && npm test && npm run test:integration && npm run test:e2e` — Expected: PASS en todas.
- [ ] **Step 6: Commit** — `feat: avisos de Claude Code en la pestaña, en macOS y en el Dock`

---

### Task 5: App empaquetada

- [ ] **Step 1:** Compilar en `release-next/`: `./node_modules/.bin/electron-vite build && ./node_modules/.bin/electron-builder --mac dir --arm64 -c.directories.output=release-next`. Después correr `TERMIA_RELEASE_DIR=release-next npm run test:packaged`. Expected: PASS.
- [ ] **Step 2:** Sin commit si no hubo cambios. Anotar el resultado en el registro.
