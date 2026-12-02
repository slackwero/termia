# Música en la barra superior: plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** la barra superior muestra y controla lo que suena en Spotify o en YouTube Music: ⏮ ⏯ ⏭, el nombre desplazándose en una franja angosta y la barra del tiempo, que se puede clicar y arrastrar.

**Architecture:**
- **Proceso principal:** un `MusicService` junta dos fuentes.
  - `SpotifySource` consulta Spotify con `/usr/bin/osascript`.
  - `YoutubeMusicSource` mantiene vivo un `stream` del adaptador `mediaremote-adapter`, que corre con `/usr/bin/perl` y está guardado en el repo y compilado al construir TermIA. Además hace `get`, `send` y `seek` con tiempo límite.
  - El servicio elige qué mostrar y le manda un `MusicSnapshot` a la interfaz por `music:changed`, como hacen los límites.
- **Interfaz:** un componente `MusicBar` en la barra superior.

**Tech Stack:** Electron 45, TypeScript, React 19, vitest, Playwright, AppleScript (`osascript`), Objective-C (el adaptador, compilado con `clang`).

**Spec:** `docs/superpowers/specs/2026-12-02-musica-en-la-barra-design.md`

## Global Constraints

- **Identificadores** (constantes en `src/shared/music.ts`):
  - Spotify: `com.spotify.client`.
  - YouTube Music: `com.google.Chrome.app.cinhimbnkkaeohfgghhklpknlkffjgod`.
  - Cualquier otra fuente se ignora.
- **TermIA nunca abre Spotify ni YouTube Music.** Todo guion de Spotify empieza por `if application id "com.spotify.client" is running`.
- **Adaptador:**
  - es `ungive/mediaremote-adapter`, en el commit `9e9dcbe`, con licencia BSD de 3 cláusulas;
  - se guarda en `vendor/mediaremote-adapter/` con su `LICENSE`;
  - se corre siempre como `/usr/bin/perl <script> <framework> …`.
- **Programas externos:** siempre con `runCommand` (`src/main/exec/run.ts`) o `spawn` sin shell, y con estos tiempos límite:

  | Llamada | Tiempo límite |
  |---|---|
  | `osascript` | 3000 ms |
  | `get`, `send` y `seek` del adaptador | 1500 ms |
  | `test` del adaptador | 5000 ms |

- **Consultas periódicas:**
  - Spotify: cada 1000 ms si suena; cada 5000 ms si está en pausa, cerrado o para notar que se abrió.
  - YouTube Music, con `get --bundle-id`: cada 5000 ms, solo mientras el "Ahora suena" sea otra app.
- **Comandos del adaptador:**
  - `send 2` pausa o reanuda, `send 4` pasa a la siguiente y `send 5` a la anterior;
  - `seek <microsegundos>` mueve la posición;
  - el `stream` se lanza con `stream --no-diff --no-artwork --micros --debounce=200`.
- **Mover la posición en pausa:** Spotify lo permite (`canSeekWhilePaused: true`). YouTube Music queda en `false` hasta comprobarlo con la app real (ver «Cierre»).
- **Duración de Spotify:** se lee en milisegundos, aunque el diccionario diga segundos; la posición viene en segundos. Se confirma con la app real (ver «Cierre»).
- **Textos exactos:**
  - el aviso de permiso: «Spotify sin permiso»;
  - con YouTube Music desactivada: «Otra app tiene el audio de macOS. Dale play en YouTube Music para volver a controlarla desde aquí»;
  - con la barra desactivada en pausa: «Dale play para mover la canción»;
  - el `NSAppleEventsUsageDescription`: «TermIA muestra lo que suena en Spotify y lo controla desde la barra superior.».
- **Interfaz:**
  - la franja del nombre mide 120 px;
  - ← y → mueven 5000 ms;
  - en una ventana angosta se esconde en este orden: tiempos, barra y nombre; los botones quedan siempre;
  - todo el texto va en español;
  - ningún archivo publicado lleva datos personales.

## Review Focus

- **Spotify no instalado, o `osascript` falla al compilar el guion:** se trata como cerrado, sin diálogos ni errores sin manejar. Lo prueba la Task 3.
- **El `stream` del adaptador muere una y otra vez:** se reinicia con espera creciente (1, 2, 4, 8 s… hasta 60 s) y, tras 5 fallas seguidas, deja de intentarlo hasta la próxima vez que se abre TermIA. YouTube Music desaparece y Spotify no se entera. Lo prueba la Task 4.
- **Un comando para una app que ya no es la que se muestra:** se hace clic en ⏯ de YouTube Music justo cuando la barra pasa a Spotify. El pedido lleva la app y el servicio lo descarta si no coincide con la que se muestra. Lo prueba la Task 5.
- **La canción cambia mientras se arrastra la barra:** al soltar, el `seek` lleva la clave de la canción que se estaba arrastrando y el servicio lo descarta si la canción ya es otra. Lo prueba la Task 5.
- **Se cierra TermIA con el `stream` vivo:** el proceso `perl` termina y no queda huérfano. Lo prueba la Task 4.

---

### Task 1: Adaptador guardado en el repo, compilado y empaquetado

**Files:**
- Create: `vendor/mediaremote-adapter/`: copia de `bin/`, `include/`, `src/` y `LICENSE` del commit `9e9dcbe`, sin `.git`, `.vscode` ni `scripts/`.
- Create: `vendor/mediaremote-adapter/ORIGEN.md`. Dice de dónde viene, el commit, la fecha, que la revisión del 2026-12-02 no encontró uso de la red y que el único proceso que lanza es su cliente de prueba, con el comando `test`.
- Create: `scripts/compilar-mediaremote.sh`
- Modify: `package.json` (`build` llama al script antes de `electron-vite build`), `.gitignore` (`resources/mediaremote/`), `electron-builder.yml` (`extraResources`, que `electron-builder.test.yml` hereda) y `mac.extendInfo` (`NSAppleEventsUsageDescription`).
- Create: `src/main/music/adapterPaths.ts`
- Test: `tests/integration/mediaremote.test.ts`, `tests/packaged/packaged.spec.ts`

**Interfaces:**
- Produces:
  - `export function mediaRemotePaths(o: { isPackaged: boolean; appPath: string; resourcesPath: string }): { script: string; framework: string; testClient: string }`. Usa el mismo patrón que `trayIconPath`: la base es `resourcesPath` si la app está empaquetada y `<appPath>/resources` si no. La carpeta es `mediaremote/`, con los archivos `mediaremote-adapter.pl`, `MediaRemoteAdapter.framework` y `MediaRemoteAdapterTestClient`.
  - El script de compilación deja en `resources/mediaremote/`:
    - el `.pl`;
    - `MediaRemoteAdapter.framework/MediaRemoteAdapter`, una dylib arm64 con firma ad-hoc (el `.pl` solo exige que exista `<framework>/<nombre>`);
    - `MediaRemoteAdapterTestClient`.

- [ ] **Step 1: Escribir la prueba de integración que falla.** `tests/integration/mediaremote.test.ts` dice: «el adaptador compilado pasa su propia prueba». Corre `/usr/bin/perl <script> <framework> <testClient> test` con `runCommand`, con un tiempo límite de 5000 ms y las rutas de `mediaRemotePaths({ isPackaged: false, appPath: <raíz del repo>, resourcesPath: '' })`, y espera `code === 0`.
- [ ] **Step 2:** `npm run test:integration -- tests/integration/mediaremote.test.ts`. Expected: FAIL, porque no existe `adapterPaths` o falta el framework.
- [ ] **Step 3: Copiar el adaptador a `vendor/`.**
  - Se baja de nuevo en el commit `9e9dcbe` a una carpeta temporal nueva, se comprueba con `git rev-parse HEAD` y se copian las carpetas listadas.
  - Se repite el grep de red y ejecución (`NSURL|URLSession|socket|curl|https?://|system\(|exec[lv]|popen|NSTask|posix_spawn`) y se anota el resultado en `ORIGEN.md`.
- [ ] **Step 4: `scripts/compilar-mediaremote.sh`** (bash con `set -euo pipefail`).
  - Compila con `clang` los `.m` de `src/adapter`, `src/private` y `src/utility`:
    - opciones: `-dynamiclib -fobjc-arc -fvisibility=default -arch arm64`, con `-I vendor/mediaremote-adapter/include` e `-I vendor/mediaremote-adapter/src`;
    - frameworks: `Foundation`, `AppKit` y `UniformTypeIdentifiers`.
  - Compila aparte el cliente de prueba (`src/test/main.m` y `src/test/NowPlayingTest.m`, con `-framework Foundation -framework MediaPlayer`).
  - Firma los dos con `codesign --force --sign -`.
  - Copia el `.pl`.
  - Si ningún archivo de `vendor/mediaremote-adapter` es más nuevo que la salida, no hace nada.
- [ ] **Step 5: Conectar todo.**
  - En `package.json`: `"build": "bash scripts/compilar-mediaremote.sh && electron-vite build"`.
  - En `.gitignore`: `resources/mediaremote/`.
  - En `electron-builder.yml`, dentro de `extraResources`: `{ from: resources/mediaremote, to: mediaremote }`.
  - En `mac.extendInfo`: `NSAppleEventsUsageDescription` con el texto exacto.
- [ ] **Step 6:** `npm run build && npm run test:integration -- tests/integration/mediaremote.test.ts`. Expected: PASS.
- [ ] **Step 7: Prueba empaquetada.** En `tests/packaged/packaged.spec.ts`, el caso «la app empaquetada trae el adaptador y pasa su prueba» corre el mismo `test` con `mediaRemotePaths({ isPackaged: true, resourcesPath: <app>/Contents/Resources, appPath: '' })` y espera 0. También comprueba que `Info.plist` tiene `NSAppleEventsUsageDescription`.
  - Run: `TERMIA_RELEASE_DIR=release-staging npm run test:packaged`, después de compilar `release-staging` como en `scripts/instalar.sh`. Expected: 15 passed.
- [ ] **Step 8: Commit.** `feat: el adaptador del "Ahora suena" viene en el repo y se compila con TermIA`.

### Task 2: Tipos y lógica pura

**Files:**
- Create: `src/shared/music.ts`, `src/main/music/parse.ts`, `src/main/music/select.ts`
- Test: `tests/unit/musicParse.test.ts`, `tests/unit/musicSelect.test.ts`

**Interfaces:**
- Produces (`src/shared/music.ts`):

```ts
export const SPOTIFY_BUNDLE_ID = 'com.spotify.client'
export const YOUTUBE_MUSIC_BUNDLE_ID = 'com.google.Chrome.app.cinhimbnkkaeohfgghhklpknlkffjgod'
export type MusicApp = 'spotify' | 'youtube-music'
export interface MusicTrack { title: string; artist: string; durationMs: number; positionMs: number; playing: boolean; at: number } // at: epoch ms en que valía positionMs
export interface SourceState { app: MusicApp; track: MusicTrack; controllable: boolean; canSeekWhilePaused: boolean }
export interface MusicSnapshot { shown: SourceState | null; spotifyDenied: boolean }
export type MusicCommand = 'toggle' | 'next' | 'previous'
export interface MusicCommandRequest { app: MusicApp; command: MusicCommand }
export interface MusicSeekRequest { app: MusicApp; trackKey: string; positionMs: number }
export function trackKey(t: Pick<MusicTrack, 'title' | 'artist' | 'durationMs'>): string
```

- Produces (`src/main/music/parse.ts`):
  - `SPOTIFY_READ_SCRIPT: string`. Si Spotify no corre, devuelve `cerrado`. Si corre, devuelve `estado␟nombre␟artista␟duraciónMs␟posiciónSegundos`, con `␟` = `character id 31`. Sin canción cargada devuelve `vacío`.
  - `parseSpotifyOutput(stdout: string, now: number): { running: boolean; track: MusicTrack | null }`.
  - `isAutomationDenied(stderr: string): boolean`, verdadero si aparece `-1743`.
  - `export interface NowPlaying { bundleId: string | null; track: MusicTrack | null }`.
  - `parseAdapterPayload(json: unknown, now: number): NowPlaying`, para el `payload` del `stream` o un elemento de la lista de `get --bundle-id`. Usa `bundleIdentifier` y `parentApplicationBundleIdentifier`, `title`, `artist`, `durationMicros`, `elapsedTimeMicros`, `timestampEpochMicros` y `playing`.
  - `parseStreamLine(line: string, now: number): NowPlaying | null`. Una línea que no es JSON válido o cuyo `type` no es `data` devuelve `null`.
- Produces (`src/main/music/select.ts`):
  - `chooseShown(spotify: SourceState | null, yt: SourceState | null, lastPlaying: MusicApp | null): SourceState | null`.

- [ ] **Step 1: Escribir las pruebas que fallan.**
  - `parseSpotifyOutput`:
    - `'cerrado'` → `{ running: false, track: null }`;
    - `'vacío'` → `{ running: true, track: null }`;
    - `'playing␟Mi Ranchito␟Cardenales␟227000␟61.4'` con `now=1000` → `{ title: 'Mi Ranchito', artist: 'Cardenales', durationMs: 227000, positionMs: 61400, playing: true, at: 1000 }`;
    - `'paused…'` → `playing: false`;
    - con campos de menos o números inválidos → `track: null`.
  - `isAutomationDenied('… (-1743)')` → `true`; con otro error → `false`.
  - `parseStreamLine`:
    - con un `data` de YouTube Music → `bundleId` igual a `YOUTUBE_MUSIC_BUNDLE_ID` y `positionMs` calculado con `elapsedTimeMicros/1000`, con `at = timestampEpochMicros/1000`;
    - con `payload: {}` (nada suena) → `{ bundleId: null, track: null }`;
    - una línea basura → `null`.
  - `chooseShown`:
    - con las dos sonando → Spotify y YouTube Music se resuelven por `lastPlaying`;
    - con una sonando y la otra en pausa → la que suena;
    - con las dos en pausa → `lastPlaying`;
    - con una `null` → la otra;
    - con las dos `null` → `null`;
    - `lastPlaying` apunta a una que ya no está → la otra.
- [ ] **Step 2:** `npm test -- tests/unit/musicParse.test.ts tests/unit/musicSelect.test.ts`. Expected: FAIL, porque los módulos no existen.
- [ ] **Step 3: Implementar.** El guion de Spotify usa `tell application id "com.spotify.client"`, nunca el nombre, así que un Spotify sin instalar falla al compilar y se trata como cerrado. La duración se lee en ms. La posición viene en segundos y se pasa a ms.
- [ ] **Step 4:** el mismo comando. Expected: PASS.
- [ ] **Step 5: Commit.** `feat: tipos y lectura de lo que suena en Spotify y YouTube Music`.

### Task 3: `SpotifySource`

**Files:**
- Create: `src/main/music/SpotifySource.ts`
- Test: `tests/unit/SpotifySource.test.ts`

**Interfaces:**
- Consumes: `SPOTIFY_READ_SCRIPT`, `parseSpotifyOutput` e `isAutomationDenied` (Task 2), y `runCommand` (`RunResult`).
- Produces:

```ts
export interface SpotifyDeps { run: typeof runCommand; osascript: string; env: () => Record<string, string>; now: () => number; setTimer: (fn: () => void, ms: number) => () => void; onChange: () => void }
export class SpotifySource {
  constructor(d: SpotifyDeps)
  start(): void; stop(): void
  state(): SourceState | null        // null: cerrado, sin canción o sin permiso
  denied(): boolean
  command(c: MusicCommand): Promise<void>
  seek(positionMs: number): Promise<void>
  retryAfterPermission(): void       // un solo intento más (al volver de Ajustes)
}
```

- `controllable` siempre vale `true` y `canSeekWhilePaused`, también `true`.
- Comandos: `toggle` usa `playpause`, `next` usa `next track` y `previous` usa `previous track`. `seek` hace `set player position to <segundos con 3 decimales>`, y el número sale de un `Number` validado, nunca de texto.
- Cada comando va dentro del mismo `if application id … is running`, y después del comando se vuelve a leer enseguida.

- [ ] **Step 1: Escribir las pruebas que fallan,** con `run` y `setTimer` falsos:
  - al empezar lee una vez; si suena, programa la siguiente lectura a 1000 ms; si está en pausa o cerrado, a 5000 ms;
  - `onChange` solo se llama si el estado cambió;
  - **Spotify no instalado:** `run` devuelve `code: 1` con un error de compilación → `state()` es `null`, `denied()` es `false`, no lanza nada y la siguiente lectura va a 5000 ms;
  - **permiso negado** (`-1743`) → `denied()` es `true`, deja de programar lecturas y `retryAfterPermission()` hace una sola lectura más;
  - `command('next')` manda un guion que contiene `next track` y la guarda del `is running`, y después lee;
  - `seek(61400)` manda `set player position to 61.400`;
  - `seek(-1)` o `seek(NaN)` no llaman a `run`;
  - `stop()` cancela el temporizador.
- [ ] **Step 2:** `npm test -- tests/unit/SpotifySource.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4:** el mismo comando. Expected: PASS.
- [ ] **Step 5: Commit.** `feat: TermIA lee y controla Spotify sin abrirlo`.

### Task 4: `YoutubeMusicSource`

**Files:**
- Create: `src/main/music/YoutubeMusicSource.ts`
- Test: `tests/unit/YoutubeMusicSource.test.ts`

**Interfaces:**
- Consumes: `parseStreamLine` y `parseAdapterPayload` (Task 2), `runCommand` y los `mediaRemotePaths` de la Task 1.
- Produces:

```ts
export interface AdapterCommand { file: string; prefix: string[] }  // ['/usr/bin/perl', script, framework] o, en pruebas, un programa falso
export interface StreamHandle { onLine(cb: (line: string) => void): void; onExit(cb: (code: number | null) => void): void; kill(): void }
export interface YoutubeMusicDeps { adapter: AdapterCommand; testClient: string | null; run: typeof runCommand; spawnStream: (file: string, args: string[]) => StreamHandle; env: () => Record<string, string>; now: () => number; setTimer: (fn: () => void, ms: number) => () => void; onChange: () => void }
export class YoutubeMusicSource {
  constructor(d: YoutubeMusicDeps)
  start(): Promise<void>   // corre `test` (5000 ms); si no da 0, la fuente queda apagada para esta sesión
  stop(): void             // mata el stream y cancela temporizadores
  state(): SourceState | null
  nowPlayingIsOther(): boolean
  command(c: MusicCommand): Promise<boolean>  // false: no se mandó (el "Ahora suena" no era YouTube Music)
  seek(positionMs: number): Promise<boolean>
}
```

- **Estado:**
  - Un evento del `stream` de YouTube Music da `track`, con `controllable: true`.
  - Un evento de otra app marca `nowPlayingIsOther` y arranca el `get --bundle-id=<id> --no-artwork --micros` cada 5000 ms:
    - con una lista vacía, `state()` vale `null`;
    - con un elemento, `track` usa ese elemento, con `controllable: false`.
  - `canSeekWhilePaused: false`.
- **Comandos:** antes de cada uno, un `get --no-artwork --micros` (1500 ms). Solo si su `bundleIdentifier` es `YOUTUBE_MUSIC_BUNDLE_ID` se manda `send 2|4|5` o `seek <ms*1000>` (1500 ms). Si no, no se manda y se devuelve `false`.

- [ ] **Step 1: Escribir las pruebas que fallan,** con `spawnStream`, `run` y `setTimer` falsos:
  - si `test` da 1, no se lanza el `stream` y `state()` es `null`;
  - si `test` da 0, se lanza el `stream` con `[...prefix, 'stream', '--no-diff', '--no-artwork', '--micros', '--debounce=200']`;
  - una línea de YouTube Music → `state().track.title`;
  - una línea de otra app → empieza el `get --bundle-id` cada 5000 ms, `controllable: false`, y con la lista vacía `state()` vale `null`;
  - **la regla de seguridad:** `command('toggle')` con un `get` previo que dice Chrome devuelve `false` y no hay ninguna llamada `send`; con un `get` que dice YouTube Music, manda `send 2` y devuelve `true`;
  - `seek(61400)` manda `seek 61400000`;
  - **el `stream` muere:** se reinicia a 1, 2, 4… s, hasta 60 s; tras 5 salidas seguidas no se reinicia y `state()` es `null`;
  - **`stop()`** llama a `kill()` del `stream` y cancela los temporizadores.
- [ ] **Step 2:** `npm test -- tests/unit/YoutubeMusicSource.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implementar.** El `spawnStream` real usa `spawn` sin shell, con `stdio: ['ignore', 'pipe', 'pipe']`, separa por líneas y mata con `SIGTERM`.
- [ ] **Step 4:** el mismo comando. Expected: PASS.
- [ ] **Step 5: Commit.** `feat: TermIA lee y controla YouTube Music por el "Ahora suena" de macOS, solo si es lo que suena`.

### Task 5: `MusicService`, IPC y conexión con la app

**Files:**
- Create: `src/main/music/MusicService.ts`
- Modify:
  - `src/main/ipc.ts`: `registerMusicIpc`;
  - `src/main/validate.ts`: `asMusicCommandRequest` y `asMusicSeekRequest`;
  - `src/shared/api.ts`: `TermiaMusicApi`;
  - `src/preload/index.ts`: el objeto `music`;
  - `src/main/testOverrides.ts`: `osascriptBin` (`TERMIA_OSASCRIPT_BIN`) y `mediaRemoteBin` (`TERMIA_MEDIAREMOTE_BIN`, un programa falso que reemplaza a `perl`, al script y al framework);
  - `src/main/index.ts`: crea, arranca y detiene el servicio en `will-quit`, y manda `music:changed`.
- Test: `tests/unit/MusicService.test.ts` y `tests/unit/validate.test.ts` (o el archivo de pruebas de `validate` que ya existe).

**Interfaces:**
- Consumes: `SpotifySource` (Task 3), `YoutubeMusicSource` (Task 4), `chooseShown` y `trackKey` (Task 2).
- Produces:

```ts
export class MusicService {
  constructor(d: { spotify: SpotifyLike; youtube: YoutubeLike; emit: (s: MusicSnapshot) => void; openAutomationSettings: () => void })
  start(): void; stop(): void
  snapshot(): MusicSnapshot
  command(r: MusicCommandRequest): Promise<void>   // descarta si r.app no es la que se muestra
  seek(r: MusicSeekRequest): Promise<void>         // descarta si la app o trackKey no coinciden con lo que se muestra
  openPermissions(): void                          // abre Ajustes y deja pedido retryAfterPermission() para el próximo foco
  windowFocused(): void
}
// shared/api.ts
export interface TermiaMusicApi { get(): Promise<MusicSnapshot>; command(r: MusicCommandRequest): Promise<void>; seek(r: MusicSeekRequest): Promise<void>; openPermissions(): void; onChange(cb: (s: MusicSnapshot) => void): Unsubscribe }
```

- Canales: `music:get`, `music:command`, `music:seek`, `music:openPermissions` y `music:changed`.
- Ajustes se abre con `shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Automation')`, fijo y en el proceso principal.
- `lastPlaying` lo lleva el servicio: la última app cuyo `track.playing` fue verdadero.

- [ ] **Step 1: Escribir las pruebas que fallan,** con fuentes falsas:
  - el `snapshot` usa `chooseShown`;
  - `emit` solo se llama si el `snapshot` cambió;
  - `command({ app: 'youtube-music', … })` con Spotify a la vista no llama a ninguna fuente;
  - `seek` con un `trackKey` distinto del de la canción a la vista no llama a nada;
  - `seek` con `positionMs` mayor que `durationMs` se recorta a la duración;
  - `spotifyDenied` refleja `spotify.denied()`;
  - `openPermissions` llama a `openAutomationSettings`, y el siguiente `windowFocused()` llama una vez a `spotify.retryAfterPermission()`.
  - `validate`: `asMusicCommandRequest` rechaza una app o un comando fuera de la lista, y `asMusicSeekRequest` rechaza un `positionMs` negativo, no entero, `NaN` o mayor que 24 h, y un `trackKey` de más de 2000 caracteres.
- [ ] **Step 2:** `npm test -- tests/unit/MusicService.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implementar y conectar.** El aviso de foco sale de `mainWindow.on('focus')`. Fuera de las variantes de prueba, `osascript` es `/usr/bin/osascript` y el adaptador es `{ file: '/usr/bin/perl', prefix: [script, framework] }`.
- [ ] **Step 4:** `npm test && npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit.** `feat: el servicio de música elige qué mostrar y valida cada pedido de la interfaz`.

### Task 6: `MusicBar` en la barra superior

**Files:**
- Create: `src/renderer/src/components/music/MusicBar.tsx`, `src/renderer/src/components/music/musicFormat.ts`
- Modify: `src/renderer/src/components/TopBar.tsx` (va entre el título y `limits`, alineada a la derecha) y `src/renderer/src/styles.css` (junto a `.meter`)
- Create: `tests/e2e/fixtures/fake-osascript.sh`, `tests/e2e/fixtures/fake-mediaremote.sh`
- Test: `tests/unit/musicFormat.test.ts`, `tests/e2e/music.spec.ts`

**Interfaces:**
- Consumes: `window.termia.music` (Task 5) y los tipos de `src/shared/music.ts`.
- Produces:
  - en `musicFormat.ts`: `formatTrackTime(ms: number): string` y `positionAt(t: MusicTrack, now: number): number`. Si la canción suena, la posición es `positionMs + (now - at)`. Se recorta a `[0, durationMs]`.
  - DOM con `data-testid`:
    - `music` es el contenedor, con `data-app`;
    - `music-prev`, `music-toggle` (con `aria-pressed` cuando suena) y `music-next` son los botones;
    - `music-title` es la franja; `music-title-text` lleva `data-scrolling="true"` si se desplaza;
    - `music-elapsed`, `music-duration` y `music-seek` (`role="slider"`) son los tiempos y la barra;
    - `music-permission` es el aviso de permiso.

- **Los programas falsos** leen el estado desde `$HOME`, como `fake-claude.sh`:
  - `fake-osascript.sh` responde con el contenido de `$HOME/spotify.txt`, o `cerrado` si no existe, y anota cada guion recibido en `$HOME/spotify-comandos.txt`;
  - `fake-mediaremote.sh` imita la línea de comandos del adaptador:
    - `test` → 0;
    - `stream` → imprime `{"type":"data","diff":false,"payload":<$HOME/ytmusic.json>}` cada vez que ese archivo cambia;
    - `get` → el JSON de `$HOME/ytmusic.json`;
    - `send` y `seek` → los anota en `$HOME/ytmusic-comandos.txt`.

- [ ] **Step 1: Escribir las pruebas que fallan.**
  - `musicFormat`: `formatTrackTime(0)` → `0:00`, `(61400)` → `1:01`, `(3_725_000)` → `1:02:05`; `positionAt` avanza solo si suena y nunca pasa de la duración.
  - En `tests/e2e/music.spec.ts` (con `launchApp({ env: { TERMIA_OSASCRIPT_BIN, TERMIA_MEDIAREMOTE_BIN } })`):
    - **«sin Spotify ni YouTube Music no se dibuja nada»:** `music` tiene `count` 0;
    - **«con Spotify sonando muestra los botones, el nombre y los tiempos»:** se escribe `spotify.txt` y se comprueba:
      - `music-title` con «Mi Ranchito · Cardenales» y `title="Mi Ranchito · Cardenales — Spotify"`;
      - `music-duration` con «3:47»;
      - `music-seek` con `aria-valuetext` como «1:01 de 3:47»;
    - **«cada botón manda su comando»:** el clic en `music-next` deja `next track` en `spotify-comandos.txt`;
    - **«un clic en la barra salta a la posición proporcional»:** un clic al 50 % del ancho de `music-seek` deja `set player position to 113.500` (±1 s);
    - **«arrastrar salta al soltar»:** con `mouse.down`, dos `move` y `up`, solo queda un `set player position`, después del `up`;
    - **«con el teclado, → avanza 5 s»;**
    - **«el nombre largo se desplaza y el corto no»;**
    - **«con Reducir movimiento no se desplaza»** (`emulateMedia({ reducedMotion: 'reduce' })`);
    - **«YouTube Music con otra app en el Ahora suena queda desactivada y lo explica»:** el `title` lleva el texto exacto y ningún `send` en `ytmusic-comandos.txt`;
    - **«YouTube Music en pausa: la barra no se mueve y lo explica»:** `aria-disabled="true"` y el texto exacto;
    - **«Spotify sin permiso muestra el aviso»:** el guion falso sale con `-1743` y aparece `music-permission` con «Spotify sin permiso».
- [ ] **Step 2:** `npm run build && ./node_modules/.bin/playwright test tests/e2e/music.spec.ts`, más el `npm test` de `musicFormat`. Expected: FAIL.
- [ ] **Step 3: Implementar.**
  - Los botones y la barra llevan `-webkit-app-region: no-drag`, como `.topbar__icon`.
  - La barra usa el estilo de `.meter`. El arrastre usa `setPointerCapture`, actualiza un valor local mientras se mueve y llama a `music.seek` una vez al soltar, con el `trackKey` del comienzo.
  - El nombre se desplaza con una animación CSS solo si `scrollWidth > clientWidth`, medido con `ResizeObserver`. Bajo `@media (prefers-reduced-motion: reduce)` no hay animación y se corta con «…».
  - El tiempo se redibuja cada 250 ms solo mientras suena.
- [ ] **Step 4:** el mismo comando. Expected: PASS, y `bundle.spec.ts` sigue en verde.
- [ ] **Step 5: Commit.** `feat: la barra superior muestra y controla la música, con el nombre desplazándose y la barra del tiempo`.

### Task 7: Ventana angosta y README

**Files:**
- Modify: `src/renderer/src/components/music/musicFormat.ts` (`musicFit`), `MusicBar.tsx`, `styles.css` y `README.md`
- Test: `tests/unit/musicFormat.test.ts`, `tests/e2e/music.spec.ts`

**Interfaces:**
- Produces: `export type MusicFit = 'completo' | 'sin-tiempos' | 'sin-barra' | 'solo-botones'` y `export function musicFit(available: number): MusicFit`.
  - Umbrales:

    | Ancho disponible | Resultado |
    |---|---|
    | 400 px o más | `completo` |
    | desde 290 px | `sin-tiempos` |
    | desde 200 px | `sin-barra` |
    | menos de 200 px | `solo-botones` |

  - Lo aplica `data-fit` en `music`, con el ancho medido con `ResizeObserver` sobre su contenedor, que es `flex: 1 1 auto; min-width: 0`.

- [ ] **Step 1: Escribir las pruebas que fallan.**
  - `musicFit(400)` → `completo`, `(399)` → `sin-tiempos`, `(289)` → `sin-barra` y `(199)` → `solo-botones`.
  - e2e **«en una ventana de 720 px la música no tapa los límites ni el título, y los botones siguen»:** con la barra lateral y el panel abiertos, `setSize(720, 600)`, se comprueba que:
    - los rectángulos de `music` y de los límites no se cruzan;
    - `music-toggle` está visible;
    - si `music-elapsed` está oculto, también lo está `music-duration`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3: Implementar,** más una línea en el README, en la sección de la barra superior. Explica qué muestra y que pide permiso para Spotify la primera vez.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5: Commit.** `fix: en una ventana angosta, la música se achica antes de tapar los límites de Claude`.

### Cierre

- [ ] Pasan `npm run typecheck`, `npm test`, `npm run test:integration` y `npm run test:e2e`, esta última sin tocar el mouse ni el teclado.
- [ ] Revisión final del diff completo.
- [ ] **Con el usuario y las apps reales:**
  - YouTube Music en pausa con un `seek`: si funciona, se pasa `canSeekWhilePaused` a `true` con su prueba;
  - en Spotify, que la duración total que muestra la barra coincida con la de la app; si no, se ajusta la unidad con su prueba;
  - que el permiso de Spotify se pida y funcione.
- [ ] `npm run instalar` con TermIA cerrada, y entregar la ruta y el commit.
