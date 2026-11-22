# Vista Puertos por casos de uso: plan de implementación

> **Para agentes:** SUB-SKILL REQUERIDA: usar superpowers:subagent-driven-development (recomendado) o superpowers:executing-plans para implementar este plan tarea por tarea. Los pasos usan casillas (`- [ ]`) para el seguimiento.

**Objetivo:** rehacer la vista Puertos en tres secciones (Router, Tuyos, Apps y macOS) con solo las acciones que piden los casos de uso, y que Terminar nunca mate el backend de Docker.

**Arquitectura:** el proceso principal clasifica cada puerto (funciones puras en `src/main/ports/classify.ts`) y decide qué acción admite; `PortsService` aplica esas restricciones y guarda la última lectura del router con su hora. La interfaz solo agrupa y muestra (`portsModel.ts`, funciones puras) y pide confirmación.

**Stack:** Electron, TypeScript, React 19, Vitest y Playwright. Sin dependencias nuevas.

**Spec:** `docs/superpowers/specs/2026-11-22-vista-puertos-design.md`.

## Restricciones globales

- Interfaz, comentarios y commits en español, con ortografía completa.
- Repo público: nada de IPs que no sean de documentación (`192.0.2.x`) o loopback, ni nombres de herramientas personales, modelos de router o rutas personales, en código, pruebas o docs fuera de `docs/privado/`.
- Todo programa externo pasa por `runCommand` con tiempo límite; nunca por una shell.
- Las pruebas nunca llaman a Docker ni al router reales: `TERMIA_DOCKER_BIN` y el `fake-router.sh`.
- Texto externo que llega a la interfaz pasa por `cleanText`.
- Sin push. Cada commit termina con `Claude-Session: https://claude.ai/code/session_01Lq6JSGJeaQQwMXDVnXYPSz`.
- Al cerrar cada tarea: `npm run typecheck` y `npm test` en verde.

## Foco de la revisión

1. **Terminar sobre el backend de Docker:** aunque la interfaz no muestre el botón, `ports:kill` con ese PID debe rechazarse (Tarea 2).
2. **`docker ps` que falla, tarda o no está instalado:** los puertos de Docker quedan en Apps como "Docker", sin acción, y la lista sale igual (Tarea 2).
3. **Abrir un puerto antes de haber leído el router:** el proceso principal lee las reglas primero, para que una regla protegida que cubra el puerto lo impida (Tarea 2).
4. **Un nombre de contenedor que no salió en el último listado** (o con caracteres raros) en `ports:stopContainer`: se rechaza (Tarea 2).
5. **Una regla con destino de rango (`ip:8000:8010`)** o un destino que no se entiende: se muestra sin cruce con la lista local y sin romper la vista (Tareas 2 y 3).

---

## Contratos compartidos (`src/shared/ports.ts`, Tarea 1)

```ts
export type PortGroup = 'tuyo' | 'app' | 'sistema'
export type PortAction = 'terminar' | 'detener' | null
export interface DockerContainer { name: string; image: string }

export interface ListeningPort {
  port: number; pid: number; process: string; addresses: string[]; exposure: Exposure
  consoleId: string | null
  group: PortGroup
  label: string                    // nombre para mostrar
  container: DockerContainer | null
  action: PortAction
}

export interface RouterRule {     // se agregan dos campos a los existentes
  /* …campos actuales… */
  toThisMac: boolean               // la IP de destino es una IPv4 de esta Mac
  internalPort: number | null      // solo si el destino es un único puerto
}

export interface RouterResult {   // se agrega un campo
  /* …campos actuales… */
  readAt: number | null            // ms de la lectura de reglas; null si no hubo lectura
}
```

---

### Tarea 1: clasificación pura y lectura de `docker ps`

**Archivos:**
- Modificar: `src/shared/ports.ts` (contratos de arriba)
- Crear: `src/main/ports/classify.ts`
- Prueba: `tests/unit/classify.test.ts`

**Interfaces que produce:**
- `parsePsProcs(stdout: string): Map<number, ProcInfo>` con `ProcInfo = { ppid: number; tty: string; comm: string }`, para `ps -axo pid=,ppid=,tty=,comm=` (`comm` es lo último y puede tener espacios).
- `parseDockerPs(stdout: string): Map<number, DockerContainer>` para `docker ps --format '{{.Names}}\t{{.Image}}\t{{.Ports}}'`: puerto del host → contenedor. Solo `/tcp`; rangos `0.0.0.0:8000-8002->…` se expanden (máximo 1000 puertos por rango).
- `isDockerBackend(process: string, comm: string): boolean`: verdadero si alguno coincide con `/com\.docker|vpnkit|docker-proxy|orbstack/i`.
- `appName(comm: string): string | null`: el nombre del primer `X.app` de la ruta.
- `classifyPort(i: { process: string; consoleId: string | null; proc: ProcInfo | undefined; container: DockerContainer | undefined; dockerBackend: boolean }): { group: PortGroup; label: string; action: PortAction; container: DockerContainer | null }`.

Orden de `classifyPort` (el primero que aplica gana):

| # | Condición | group | label | action |
|---|---|---|---|---|
| 1 | `consoleId` | tuyo | `process` | terminar |
| 2 | `dockerBackend` y `container` | tuyo | `container.name` | detener |
| 3 | `dockerBackend` sin `container` | app | `Docker` | null |
| 4 | `basename(comm) === 'claude'` o `comm` contiene `/claude/versions/` | app | `Claude Code` | terminar |
| 5 | `tty` distinto de `??`, `-` y vacío | tuyo | `process` | terminar |
| 6 | `comm` empieza con `/System/`, `/usr/libexec/`, `/usr/sbin/` o `/sbin/` | sistema | `ControlCenter` → `Receptor AirPlay`, `rapportd` → `Continuidad`; si no, `appName(comm) ?? process` | null |
| 7 | el resto | app | `appName(comm) ?? process` | terminar |

- [ ] **Paso 1: pruebas que fallan** en `tests/unit/classify.test.ts`:
  - `parsePsProcs` lee `' 62113  6423 ??       /Applications/Google Drive.app/Contents/MacOS/Google Drive'` como `{ ppid: 6423, tty: '??', comm: '/Applications/Google Drive.app/Contents/MacOS/Google Drive' }` y `' 7391  6372 ttys006  claude'` con `tty: 'ttys006'`.
  - `parseDockerPs` con `'db\tmysql:8.0\t0.0.0.0:3307->3306/tcp, [::]:3307->3306/tcp'` y `'web\tnginx\t127.0.0.1:8090->80/tcp'` da `3307 → {db, mysql:8.0}` y `8090 → {web, nginx}`; `'x\ty\t3306/tcp'` (sin publicar) no agrega nada; `'r\tz\t0.0.0.0:8000-8002->8000-8002/tcp'` da 8000, 8001 y 8002; `'u\tz\t0.0.0.0:53->53/udp'` no agrega nada.
  - `classifyPort` para cada fila de la tabla, incluidos: backend de Docker con PID de consola sigue siendo regla 1 solo si `consoleId` (no es el caso real); `com.docker.backend` sin contenedor → `app`, `Docker`, `null`; `ControlCenter` con `comm` en `/System/…` → `sistema`, `Receptor AirPlay`, `null`; `/Applications/Warp.app/Contents/MacOS/stable` sin tty → `app`, `Warp`, `terminar`; `node` con `tty: 'ttys003'` → `tuyo`; `adb` (comm sin ruta) sin tty → `app`, `adb`.
- [ ] **Paso 2:** `npx vitest run tests/unit/classify.test.ts` → FALLA (no existe el módulo).
- [ ] **Paso 3:** implementar `classify.ts` y los contratos de `src/shared/ports.ts`. Si `typecheck` se queja de los campos nuevos en `PortsService` o `PortsView`, esa adaptación es de las Tareas 2 y 3: aquí basta con que compile `classify.ts` y sus pruebas (`npx vitest run tests/unit/classify.test.ts` en verde).
- [ ] **Paso 4:** commit `feat: clasificación de puertos por sección y lectura de docker ps`.

### Tarea 2: `PortsService`, IPC y cableado

**Archivos:**
- Modificar: `src/main/ports/PortsService.ts`, `src/main/testOverrides.ts`, `src/main/validate.ts`, `src/main/ipc.ts`, `src/main/index.ts`, `src/preload/index.ts`, `src/shared/api.ts`
- Prueba: `tests/unit/PortsService.test.ts`, `tests/unit/testOverrides.test.ts` (si existe; si no, en `PortsService.test.ts` basta)

**Interfaces:**
- Consume: todo lo de la Tarea 1.
- `PortsServiceDeps` agrega `dockerBin?: string`, `localAddresses: () => string[]`, `now: () => number`.
- `list()` ahora: `ps -axo pid=,ppid=,tty=,comm=`; si algún puerto tiene `isDockerBackend`, corre `docker ps --format '{{.Names}}\t{{.Image}}\t{{.Ports}}'` (binario: `dockerBin ?? tools.which('docker')`, tiempo límite 5 s); si falla o no está, sigue sin contenedores. Guarda `lastKillable` (PID con `action === 'terminar'`) y `lastContainers` (nombres con `action === 'detener'`). `label` y `container` pasan por `cleanText` (80).
- `kill(pid)`: rechaza con `InvalidInputError('ese proceso no se puede terminar desde aquí')` si el PID no está en `lastKillable`.
- `stopContainer(name: string): Promise<void>`: rechaza si `name` no está en `lastContainers`; corre `docker stop <name>` con 30 s; error con la primera línea de stderr.
- `routerLast(): RouterResult | null`: la última lectura (correcta o con error), sin correr nada.
- `runList` agrega `toThisMac` e `internalPort` a cada regla (destino `ip:puerto` o `ip:ini:fin`; IPv4 comparada con `localAddresses()`; si no se entiende, `toThisMac: false`, `internalPort: null`) y `readAt: now()`; guarda el resultado para `routerLast`.
- `routerOpen(port)`: si no hay una lectura correcta guardada, corre primero el listado; después aplica la regla de protegidas existente.
- `testOverrides` agrega `dockerBin` (`TERMIA_DOCKER_BIN`) y `localAddresses` (`TERMIA_LOCAL_ADDRESSES`, separadas por coma).
- `validate.ts`: `asContainerName(x: unknown): string` con `/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/`.
- IPC nuevos: `ports:routerLast`, `ports:stopContainer` (con `asContainerName`). API: `routerLast(): Promise<RouterResult | null>`, `stopContainer(name: string): Promise<void>`.
- `index.ts`: `localAddresses` desde `os.networkInterfaces()` (IPv4, no internas), salvo override; `now: Date.now`; `dockerBin` del override.

- [ ] **Paso 1: pruebas que fallan** en `PortsService.test.ts` (adaptar `PS_OUT` al formato con tty):
  - `list` sin backend de Docker no llama a `docker`.
  - con `p500\nccom.docker.backend\nn*:3307` y un `docker ps` falso que publica 3307 → el puerto sale `tuyo`, `label` del contenedor, `action: 'detener'`; `kill(500)` rechaza; `stopContainer('db')` corre `docker stop db`; `stopContainer('otro')` rechaza.
  - con `docker ps` que sale con código 1 → el puerto sale `app`, `Docker`, `action: null`, y `list` no falla.
  - `kill` de un proceso de `/System/…` rechaza; de uno con tty se permite.
  - `routerList` con `localAddresses: () => ['192.0.2.5']`: `dev-8080` (`192.0.2.5:8080`) sale `toThisMac: true, internalPort: 8080`; la protegida (`192.0.2.9:443`) `toThisMac: false`; `readAt` es el `now()` inyectado; `routerLast()` devuelve ese mismo resultado y antes de leer devuelve `null`.
  - `routerOpen(443)` sin lectura previa corre el listado primero y rechaza por la protegida, sin correr `abrir`.
- [ ] **Paso 2:** `npx vitest run tests/unit/PortsService.test.ts` → FALLA.
- [ ] **Paso 3:** implementar lo de arriba.
- [ ] **Paso 4:** `npm run typecheck` (la vista vieja puede requerir tocar tipos mínimos; no rehacerla aquí) y `npm test` → verde.
- [ ] **Paso 5:** commit `feat: Puertos clasifica, protege Docker y guarda la lectura del router`.

### Tarea 3: la vista en tres secciones

**Archivos:**
- Crear: `src/renderer/src/components/ports/portsModel.ts`, `RouterSection.tsx`, `PortsSection.tsx`
- Rehacer: `src/renderer/src/components/ports/PortsView.tsx`
- Modificar: `src/renderer/src/styles.css` (bloque "Vista Puertos"), `tests/e2e/ports.spec.ts`, `tests/e2e/fixtures/fake-router.sh`, `README.md` (sección Puertos)
- Crear: `tests/e2e/fixtures/fake-docker.sh` (imprime nada, sale 0)
- Prueba: `tests/unit/portsModel.test.ts`

**Interfaces que produce (`portsModel.ts`, puras):**
- `groupPorts(ports: ListeningPort[]): Record<PortGroup, ListeningPort[]>`
- `summary(ports: ListeningPort[]): string`: etiquetas únicas en orden, con `×N` si se repiten: `'adb · Google Drive · Warp · Claude Code ×4'`.
- `listenStatus(rule: RouterRule, ports: ListeningPort[]): 'escucha' | 'solo-local' | 'nada' | null` (`null` si no es hacia esta Mac o no tiene `internalPort`; `solo-local` si todo lo que escucha en ese puerto es `exposure: 'local'`).
- `openWarning(port: number, ports: ListeningPort[]): string`: `Ahí escucha <label>.` / `Ahora nada escucha en el puerto N: desde afuera no va a responder.` / `<label> escucha solo en esta Mac: el router no le va a llegar sin un relé.`
- `firstUrl(output: string): string | null`: la primera `https?://\S+`.

**Textos fijos:** título de secciones `Router`, `Tuyos`, `Apps`, `macOS`; `leídas hace …` con `relativeTime` de `src/shared/time.ts`; botón `Volver a leer`; `esta Mac` / `otro equipo`; `✓ escucha` / `escucha solo en esta Mac` / `nada escucha en N`; campo con etiqueta `Abrir un puerto` y botón `Abrir`; etiqueta de alcance `visible en tu red` (clase ámbar actual) / `solo esta Mac` / la dirección; botones `Terminar`, `Detener`, `Cerrar`, `Copiar URL`. Confirmaciones:
- Terminar: `¿Terminar <label> (PID n), que escucha en el puerto p?`
- Detener: `¿Detener el contenedor <name> (<image>)? Se apagan todos sus puertos.`
- Abrir: `Esto expone el puerto N de esta Mac a internet. ` + `openWarning(...)`
- Cerrar: el texto actual.

**Comportamiento:**
- Al montar: `routerConfigured()`; si está configurado, `routerLast()` y, si da `null`, `routerList()`. Nada de lectura en el sondeo.
- Lista local con `startPolling` cada 5 s, como hoy. Sin botón Actualizar general.
- Router y Tuyos abiertos; Apps y macOS plegados (botón con `aria-expanded`), con `summary` al lado del título y el total.
- Fila: puerto (mono), `label` (o el nombre de la consola si tiene `consoleId`, que activa la consola al clic, como hoy), imagen del contenedor en tenue, etiqueta de alcance y un solo botón a la derecha según `action`. macOS sin botón.
- Abrir un puerto: `input type="number"` 1–65535; Abrir deshabilitado si no es válido o el router está ocupado. Si una regla protegida del último listado lo cubre, se muestra `Ese puerto lo cubre una regla protegida` y no se abre la confirmación.
- Tras abrir: se muestra la salida; si `firstUrl` da algo, botón `Copiar URL` que usa `window.termia.app.copyText`.

- [ ] **Paso 1: pruebas que fallan** en `tests/unit/portsModel.test.ts`: `summary` con `['adb','Warp','Claude Code','Claude Code']` → `'adb · Warp · Claude Code ×2'`; `listenStatus` en sus cuatro resultados, incluida una regla de rango (`null`); `openWarning` en sus tres casos; `firstUrl('Regla creada\nURL pública: http://192.0.2.200:5173\nok')` → `'http://192.0.2.200:5173'` y `null` sin URL.
- [ ] **Paso 2:** `npx vitest run tests/unit/portsModel.test.ts` → FALLA.
- [ ] **Paso 3:** implementar `portsModel.ts`, los componentes y los estilos (filas de una o dos líneas, botón a la derecha; nada de botones que se partan en tres líneas).
- [ ] **Paso 4: e2e** en `ports.spec.ts`, con `env: { TERMIA_DOCKER_BIN: fake-docker.sh, TERMIA_LOCAL_ADDRESSES: '192.0.2.5' }`:
  - las reglas aparecen sin apretar nada; `dev-9999` dice `esta Mac` y tiene `Cerrar`; `SISTEMA_X` dice `otro equipo` y no tiene `Cerrar`.
  - un servidor lanzado desde la consola (`typeInConsole` con `node -e "require('http').createServer((q,s)=>s.end('ok')).listen(<puerto>,'127.0.0.1')"`) aparece en `Tuyos` con `Terminar` y el nombre de la consola.
  - escribir `7547` en Abrir un puerto muestra el aviso de protegida y no abre confirmación; escribir el puerto del servidor y Abrir → confirmación con `expone el puerto` y `solo esta Mac` → el registro dice `open <puerto>` → aparece `Copiar URL` (el `fake-router.sh` imprime `URL pública: http://192.0.2.200:<puerto>` al abrir).
  - `Cerrar` en `dev-9999` → registro `close 9999`.
  - las secciones `Apps` y `macOS` empiezan plegadas.
- [ ] **Paso 5:** `npm run typecheck`, `npm test` y `npx playwright test tests/e2e/ports.spec.ts` (tras `npm run build`) → verde.
- [ ] **Paso 6:** README, sección "Puertos": tres secciones, acciones por sección, lectura del router una vez y Volver a leer, Abrir un puerto, Docker con Detener.
- [ ] **Paso 7:** commit `feat: vista Puertos en tres secciones con solo las acciones necesarias`.

### Tarea 4: cierre

- [ ] `npm run typecheck`, `npm test`, `npm run test:integration`, `npm run test:e2e` en verde.
- [ ] `npm run dist` hacia `release-next/` (como en la iteración anterior) y `npm run test:packaged`.
- [ ] Una revisión final de toda la rama por un revisor nuevo; arreglar lo que encuentre.
- [ ] Registro privado en `docs/privado/2026-11-22-puertos-registro.md` y estado en `CLAUDE.md`.
- [ ] Abrir la app nueva para el usuario.
