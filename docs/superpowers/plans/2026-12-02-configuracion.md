# Configuración de TermIA: plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** una pestaña ⚙ Configuración, que se abre con ⌘, o con un engranaje al pie de la barra de actividad, con 12 ajustes que se aplican al instante y se guardan en `ajustes.json`.

**Architecture:**
- **El proceso principal es el dueño de los ajustes.** `SettingsStore` los lee y escribe en `ajustes.json`, valida cada cambio y aplica los suyos: el ícono de la barra de menú, el número del Dock, los avisos, la música y el inicio de sesión. Después avisa con `settings:changed`.
- **La interfaz los guarda en su estado** y aplica los suyos: los límites, la música, xterm, los atajos del editor y el cierre de la última pestaña.
- **La pestaña** es un tercer tipo de `TabRef`. «Qué consola está activa» pasa a una sola función, `activeConsoleId`.

**Tech Stack:** Electron 45, TypeScript, React 19, xterm.js, vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-02-configuracion-design.md`

## Global Constraints

- **Los 12 ajustes** (claves de `Settings`, sus valores por omisión y sus rangos):

  | Clave | Por omisión | Valores |
  |---|---|---|
  | `limitsDisplay` | `'barra-y-numero'` | `'solo-numero'`, `'ocultos'` |
  | `music` | `true` | |
  | `musicSpotify` | `true` | |
  | `musicYoutube` | `true` | |
  | `closeOnLastTab` | `true` | |
  | `fontSize` | 13 | entero de 10 a 24 |
  | `lineHeight` | 1.25 | de 1.0 a 2.0, en pasos de 0.05 |
  | `cursorBlink` | `true` | |
  | `scrollback` | 10000 | de 1000 a 100000, en pasos de 1000 |
  | `notifications` | `true` | |
  | `notificationSound` | `true` | |
  | `dockBadge` | `true` | |
  | `editorShortcuts` | `true` | |
  | `trayIcon` | `true` | |

- **`openAtLogin`** no se guarda: es lo que dice macOS (`app.getLoginItemSettings().openAtLogin`). En pruebas y desarrollo (`testHooks`) se usa siempre uno falso en memoria. Nunca el real.
- **`ajustes.json`:**
  - vive en `app.getPath('userData')`;
  - guarda `{ "version": 1, …solo lo que difiere del valor por omisión }`;
  - se escribe con `writeJsonAtomic`;
  - un valor inválido o desconocido vale su valor por omisión;
  - un archivo roto no se sobrescribe hasta el primer cambio.
- **Textos de la pantalla (exactos):**
  - pestaña «Configuración», menú TermIA › «Ajustes…» (⌘,), engranaje con `aria-label` «Configuración»;
  - secciones: «Barra superior», «Al cerrar y abrir», «Terminal», «Avisos de Claude» y «Otros»;
  - el botón para volver al valor por omisión: «Restablecer».
- **Interlineado:** se muestra con coma decimal («1,25»).
- **Cierre:** sin pestañas (ni consolas, ni editores, ni Configuración), TermIA se cierra si `closeOnLastTab` es `true`; si no, se abre una consola nueva en `~`. Configuración se inserta a la derecha de la activa y nunca se fija.
- **Lo que hace cada ajuste apagado:**
  - con `music` en `false`, o con los dos de Spotify y YouTube Music en `false`, no se consulta ninguna fuente;
  - `notificationSound` se ve desactivado si `notifications` es `false`;
  - `musicSpotify` y `musicYoutube` se ven desactivados si `music` es `false`.
- **Reactivar** el Dock o el ícono muestra el estado actual: el conteo y los límites se conservan.
- Todo en español, con ortografía completa. Nada personal en lo publicado.

## Review Focus

- **Un comando de menú con Configuración activa** (⌘K, «Explicar», ⇧⌘E o ⌘S) no debe actuar sobre la última consola ni sobre un editor oculto. Lo prueba la Task 4.
- **Achicar «Líneas que se guardan»** con una consola llena de salida no rompe esa consola: sigue escribiendo y desplazándose. Lo prueba la Task 5.
- **`ajustes.json` editado a mano con basura** (tipos cambiados o números fuera de rango): TermIA arranca con los valores por omisión para esas claves y conserva las válidas. Lo prueba la Task 1.
- **Cerrar la pestaña Configuración** cuando es la última pestaña: respeta `closeOnLastTab`. Lo prueba la Task 5.
- **Apagar el ícono de la barra de menú y volver a encenderlo:** muestra los límites y el sistema actuales, sin duplicar el ícono. Lo prueba la Task 3.

---

### Task 1: Modelo de ajustes, saneo y validación

**Files:**
- Create: `src/shared/settings.ts`
- Modify: `src/main/validate.ts` (`asSettingsPatch`)
- Test: `tests/unit/settings.test.ts`, `tests/unit/validate.test.ts`

**Interfaces:**
- Produces (`src/shared/settings.ts`):

```ts
export type LimitsDisplay = 'barra-y-numero' | 'solo-numero' | 'ocultos'
export interface Settings { limitsDisplay: LimitsDisplay; music: boolean; musicSpotify: boolean; musicYoutube: boolean; closeOnLastTab: boolean; fontSize: number; lineHeight: number; cursorBlink: boolean; scrollback: number; notifications: boolean; notificationSound: boolean; dockBadge: boolean; editorShortcuts: boolean; trayIcon: boolean }
export const DEFAULT_SETTINGS: Settings
export interface SettingsSnapshot { settings: Settings; openAtLogin: boolean }
export type SettingsPatch = Partial<Settings> & { openAtLogin?: boolean }
export function isValidSetting<K extends keyof Settings>(key: K, value: unknown): value is Settings[K]
export function sanitizeSettings(raw: unknown): Settings        // lo inválido vale su valor por omisión
export function settingsDiff(s: Settings): Partial<Settings>    // solo lo que difiere del valor por omisión
```

- Produces (`validate.ts`): `asSettingsPatch(x: unknown): SettingsPatch`. Lanza `InvalidInputError` si hay una clave desconocida, un valor inválido o el pedido está vacío.

- [ ] **Step 1: Escribir las pruebas que fallan.**
  - `sanitizeSettings` con:
    - `undefined`, `null`, `[]` o un texto → `DEFAULT_SETTINGS`;
    - `{ fontSize: 30, cursorBlink: 'no', lineHeight: 1.5, extra: 1 }` → `fontSize` 13, `cursorBlink` `true`, `lineHeight` 1.5 y sin `extra`;
    - `{ lineHeight: 1.33 }` → 1.25, porque no es un paso de 0.05;
    - `{ scrollback: 2500 }` → 10000;
    - `{ limitsDisplay: 'nada' }` → `'barra-y-numero'`.
  - `settingsDiff(DEFAULT_SETTINGS)` → `{}`; con `fontSize` 14 → `{ fontSize: 14 }`.
  - `asSettingsPatch`: `{ fontSize: 14 }` y `{ openAtLogin: true }` pasan; `{}`, `{ fontSize: 9 }`, `{ ruta: '/x' }` y `{ openAtLogin: 'si' }` lanzan.
- [ ] **Step 2:** `npm test -- tests/unit/settings.test.ts tests/unit/validate.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implementar.** Los pasos de `lineHeight` se comparan con tolerancia: `Math.abs(v * 20 - Math.round(v * 20)) < 1e-9`.
- [ ] **Step 4:** el mismo comando. Expected: PASS.
- [ ] **Step 5: Commit.** `feat: el modelo de los ajustes de TermIA, con valores por omisión y validación`.

### Task 2: `SettingsStore`, IPC, menú ⌘, e inicio de sesión

**Files:**
- Create: `src/main/settings/SettingsStore.ts`
- Modify:
  - `src/main/ipc.ts` (`registerSettingsIpc`), `src/shared/api.ts` (`TermiaSettingsApi`) y `src/preload/index.ts`;
  - `src/shared/types.ts` (`MenuAction` suma `{ type: 'openSettings' }`) y `src/main/menu.ts` (en el submenú TermIA, después de «Acerca de», un separador y `item('settings', 'Ajustes…', 'CmdOrCtrl+,', { type: 'openSettings' })`);
  - `src/main/index.ts`: crea el store antes de la ventana, la música, los avisos y el ícono.
- Test: `tests/unit/SettingsStore.test.ts`

**Interfaces:**
- Consumes: Task 1.
- Produces:

```ts
export interface LoginItem { get(): boolean; set(on: boolean): void }
export class SettingsStore {
  constructor(d: { file: string; loginItem: LoginItem; onChange: (s: SettingsSnapshot) => void })
  load(): Promise<void>
  current(): Settings
  snapshot(): SettingsSnapshot
  update(p: SettingsPatch): Promise<SettingsSnapshot>   // aplica, guarda (si cambió algo del archivo) y avisa
}
// shared/api.ts
export interface TermiaSettingsApi { get(): Promise<SettingsSnapshot>; update(p: SettingsPatch): Promise<SettingsSnapshot>; onChange(cb: (s: SettingsSnapshot) => void): Unsubscribe }
```

- **Canales:** `settings:get`, `settings:update` (con `asSettingsPatch`) y `settings:changed`.
- **El inicio de sesión real** es `{ get: () => app.getLoginItemSettings().openAtLogin, set: (on) => app.setLoginItemSettings({ openAtLogin: on }) }`, y solo se usa si `!testHooks`. En pruebas, uno en memoria.

- [ ] **Step 1: Escribir las pruebas que fallan,** con una carpeta temporal:
  - sin archivo → los valores por omisión;
  - con un archivo válido → sus valores;
  - con JSON roto → los valores por omisión, y el archivo queda intacto hasta el primer `update`;
  - `update({ fontSize: 14 })` escribe `{ version: 1, fontSize: 14 }` y llama a `onChange` una vez;
  - `update({ fontSize: 13 })` desde 14 deja el archivo en `{ version: 1 }`;
  - `update({ openAtLogin: true })` llama a `loginItem.set(true)`, no escribe esa clave en el archivo y el `snapshot` la lee de `loginItem.get()`.
- [ ] **Step 2:** `npm test -- tests/unit/SettingsStore.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implementar y conectar.** `MenuAction` `openSettings` llega a `handleMenu`, que por ahora no hace nada: la Task 4 lo usa.
- [ ] **Step 4:** `npm test && npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit.** `feat: los ajustes se guardan en ajustes.json y llegan a la interfaz; ⌘, en el menú`.

### Task 3: Lo que aplica el proceso principal

**Files:**
- Modify:
  - `src/main/notify/DockBadge.ts`: `setEnabled(on: boolean)`, que conserva el conteo;
  - `src/main/index.ts`:
    - el `show` del notificador mira `notifications` y usa `silent: !notificationSound`;
    - el ícono: `trayIcon` en `false` llama a `tray.dispose()` y deja `tray = null`; en `true` crea un `AppTray` nuevo con `start(limits.current())` y llama a `system.notify()`;
    - la música: `music.setEnabled(...)`;
  - `src/main/music/MusicService.ts`: `setEnabled({ spotify: boolean; youtube: boolean }): void`, que arranca o para cada fuente;
  - el arranque: cada fuente empieza solo si está habilitada.
- Test: `tests/unit/DockBadge.test.ts` (crear o ampliar), `tests/unit/MusicService.test.ts` y `tests/unit/settingsEffects.test.ts`

**Interfaces:**
- Produces:
  - `export function applyMainSettings(s: Settings, prev: Settings | null, fx: MainEffects): void`, en `src/main/settings/applyMainSettings.ts`, con `MainEffects = { setTray(on: boolean): void; setDockBadge(on: boolean): void; setMusic(m: { spotify: boolean; youtube: boolean }): void }`;
  - solo llama a lo que cambió, salvo con `prev` en `null`, que llama a todo;
  - la música es `{ spotify: music && musicSpotify, youtube: music && musicYoutube }`;
  - las notificaciones se leen en el momento de mostrarlas, con `store.current()`.

- [ ] **Step 1: Escribir las pruebas que fallan.**
  - `DockBadge`: `set(3)`, después `setEnabled(false)` aplica 0, después `set(5)` no aplica nada y `setEnabled(true)` aplica 5.
  - `MusicService.setEnabled({ spotify: false, youtube: true })` llama a `spotify.stop()` y `snapshot().shown` no muestra Spotify; volver a `true` llama a `spotify.start()`.
  - `applyMainSettings`:
    - sin `prev` llama a las tres;
    - con un cambio solo en `trayIcon`, solo llama a `setTray`;
    - apagar `music` es `setMusic({ spotify: false, youtube: false })`;
    - apagar y volver a encender el ícono llama a `setTray(false)` y después `setTray(true)`, una vez cada una.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3: Implementar.** En `index.ts`, `setTray(true)` nunca crea un segundo ícono si ya hay uno.
- [ ] **Step 4:** `npm test && npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit.** `feat: el ícono, el Dock, los avisos y la música obedecen a los ajustes`.

### Task 4: La pestaña Configuración

**Files:**
- Modify:
  - `src/renderer/src/state/store.ts`:
    - `TabRef` suma `{ kind: 'settings' }`;
    - `AppState` suma `settingsActive: boolean` y `settings: SettingsSnapshot`;
    - nuevos: `activeConsoleId(s)`, `openSettings()` y `closeSettings()`;
    - toda activación de una consola o un editor pone `settingsActive: false`;
    - `openSettings` pone `activeEditorId: null`;
  - `App.tsx`, `TabStrip.tsx`, `StatusBar.tsx`, `ExplainPanel.tsx`, `consoles/ConsolesView.tsx` y `state/gitPolling.ts`: donde hoy dice `activeEditorId === null` para saber que una consola está activa, pasa a usar `activeConsoleId`;
  - `ActivityBar.tsx`: el engranaje al pie, separado con `margin-top: auto`;
  - `App.tsx`:
    - `handleMenu` atiende `openSettings`, y `closeConsole` con Configuración activa la cierra;
    - el arranque espera `settings.get()` antes de `addConsole()`.
- Create: `src/renderer/src/components/settings/SettingsView.tsx` (las filas, los controles y «Restablecer»)
- Test: `tests/e2e/settings.spec.ts`

**Interfaces:**
- Consumes: `window.termia.settings` (Task 2).
- Produces:
  - `export function activeConsoleId(s: AppState): ConsoleId | null`, que da `null` si hay un editor o Configuración activos;
  - DOM:
    - `data-testid="settings"` en la vista;
    - `data-testid="open-settings"` en el engranaje;
    - la pestaña lleva `data-testid="tab"` y `data-kind="settings"`;
    - cada fila lleva `data-testid="setting"` y `data-key="<clave>"`, con un control `data-testid="setting-control"` y, si difiere del valor por omisión, `data-testid="setting-reset"`;
  - `StatusBar`, con Configuración activa, se dibuja vacía.

- [ ] **Step 1: Escribir las pruebas que fallan** en `tests/e2e/settings.spec.ts`:
  - **«⌘, y el engranaje abren la pestaña, y una segunda vez activan la misma»:** con `clickMenu(app, 'settings')`, el engranaje y otra vez `clickMenu`, sigue habiendo una sola pestaña `data-kind="settings"`, activa;
  - **«con Configuración activa, ⌘K y Explicar no tocan la consola»:** después de `echo hola`, con Configuración activa, `clickMenu('clear')` no borra el texto de la consola; al volver a ella, sigue «hola»;
  - **«cerrar la pestaña con ⌘W vuelve a la consola»;**
  - **«un cambio se guarda y sobrevive a reabrir TermIA»:** el tamaño de letra pasa a 15 con el control, se cierra, se relanza con `dirs` iguales y el control muestra 15;
  - **«Restablecer vuelve al valor por omisión y desaparece»;**
  - **«el interlineado se muestra con coma»:** «1,25».
- [ ] **Step 2:** `npm run build && ./node_modules/.bin/playwright test tests/e2e/settings.spec.ts`. Expected: FAIL.
- [ ] **Step 3: Implementar.**
  - Los controles:
    - el interruptor es un `button` con `role="switch"` y `aria-checked`;
    - los límites usan un grupo de tres botones con `aria-pressed`;
    - los números usan un `input type="text"` con `inputMode="decimal"` y botones ▴▾ que suman o restan un paso. Se valida al perder el foco o con Enter; si el valor es inválido, vuelve al que tenía.
  - «Abrir TermIA al iniciar sesión» usa `openAtLogin`.
  - Los interruptores dependientes se ven desactivados según las reglas de «Global Constraints».
- [ ] **Step 4:** el mismo comando, más `tests/e2e/editor.spec.ts`, `tabs.spec.ts`, `consoles.spec.ts` y `explain.spec.ts`. Expected: PASS.
- [ ] **Step 5: Commit.** `feat: la pestaña Configuración, con ⌘, y un engranaje al pie de la barra de actividad`.

### Task 5: Lo que aplica la interfaz

**Files:**
- Modify:
  - `TopBar.tsx` (`limitsDisplay`);
  - `MusicBar.tsx`: no se dibuja si `music` está apagado o si están apagadas las dos fuentes;
  - `TerminalView.tsx`: opciones iniciales desde `settings` y un efecto que, al cambiar, asigna `term.options.fontSize`, `lineHeight`, `cursorBlink` y `scrollback`, y reajusta con el `fit` que ya usa la vista;
  - `StatusBar.tsx` (`editorShortcuts`);
  - `store.ts`: `whenNoTabs()` hace `closeWindow()` o `addConsole()` según `closeOnLastTab`, y la usan `removeConsole`, `removeEditor` y `closeSettings`;
  - `styles.css`;
  - `README.md`: una sección «Configuración» con la lista de ajustes.
- Test: `tests/e2e/settings.spec.ts`

**Interfaces:**
- Consumes: `settings` del estado (Task 4).

- [ ] **Step 1: Escribir las pruebas que fallan:**
  - **«Límites solo como número»** y **«Límites ocultos»**, con `TERMIA_LIMITS_FILE`, o con el mecanismo que ya usa `limits.spec.ts` para dar datos:
    - `.meter__track` tiene `count` 0 y se ve «21 %»;
    - con `ocultos`, `limits` tiene `count` 0;
  - **«Apagar la música la oculta y deja de consultar»,** con `fake-osascript.sh`: `music` desaparece y el archivo de comandos deja de crecer en 3 s;
  - **«El tamaño de letra cambia en la consola abierta»:** `getTerminal` en la página, o el `font-size` calculado de `.xterm-rows`, pasa de 13 px a 16 px;
  - **«Achicar las líneas guardadas con una consola llena no la rompe»:** con `seq 1 30000` y `scrollback` en 1000, después `echo sigue-$((2+3))` y se ve «sigue-5»;
  - **«Sin atajos del editor, la barra muestra solo archivo y cursor»;**
  - **«Con Cerrar la última consola apagado, cerrar la última abre una nueva en ~»,** y lo mismo al cerrar Configuración cuando es la última pestaña;
  - **«Con el ajuste encendido, cerrar Configuración siendo la última pestaña cierra TermIA»:** `app.process()` termina.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3: Implementar,** más el README.
- [ ] **Step 4:** `npm run build && ./node_modules/.bin/playwright test tests/e2e/settings.spec.ts tests/e2e/limits.spec.ts tests/e2e/music.spec.ts`. Expected: PASS.
- [ ] **Step 5: Commit.** `feat: los límites, la música, la terminal, los atajos y el cierre obedecen a la Configuración`.

### Cierre

- [ ] Pasan `npm run typecheck`, `npm test`, `npm run test:integration` y `npm run test:e2e`, esta última sin tocar el mouse ni el teclado.
- [ ] Revisión final del diff completo.
- [ ] `npm run instalar` con TermIA cerrada, y entregar la ruta y el commit.
