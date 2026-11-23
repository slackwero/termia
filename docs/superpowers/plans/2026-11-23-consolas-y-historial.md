# Consolas, Historial y colores: plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** acercar la barra lateral a las pestañas verticales de Warp (cerrar y manejar una consola desde la lista), renombrar Rutas y Consolas abiertas, y que dos proyectos abiertos nunca compartan color.

**Architecture:** todo vive en la interfaz (React + store propio en `src/renderer/src/state/store.ts`), salvo el color guardado por proyecto, que se suma al `RoutesStore` del proceso principal como un tercer JSON. La asignación de colores es una función pura en `src/shared/palette.ts` que el store aplica en cada `setState`.

**Tech Stack:** Electron, React 19, xterm.js, Vitest (unitarias), Playwright (de punta a punta).

**Spec:** `docs/superpowers/specs/2026-11-23-consolas-y-historial-design.md`

## Global Constraints

- Todo texto visible en español, con ortografía completa.
- Nada personal ni corporativo en lo publicado (código, README, specs y planes): sin nombres de repos del trabajo, IPs ni rutas personales.
- Interlineado de la consola: `1.25`.
- Paleta: los 8 colores de `PALETTE`, sin agregar otros.
- Nombres: «Historial» (título `HISTORIAL`) y «Consolas» (título `CONSOLAS`). Los ids internos (`'routes'`, `'consoles'`, `data-testid="view-routes"`) no cambian.
- Pruebas: `npm test` (unitarias), `npm run test:e2e` (de punta a punta), `npm run typecheck`.

## Review Focus

- Más de 8 proyectos abiertos a la vez: los colores se repiten (vuelve al del hash), sin romperse ni cambiar los de los proyectos que ya estaban abiertos.
- Una consola sin proyecto (todavía sin carpeta) o sin rama: el menú no ofrece colores y «Copiar rama» / «Copiar carpeta» aparecen deshabilitados.
- El × de la fila en una consola con un comando en curso pide la misma confirmación que la X de la pestaña.
- Abrir un archivo desde una consola fijada: el editor no queda entre las fijadas, va justo después de ellas.
- Cerrar la última consola con un editor abierto (con o sin cambios): TermIA sigue abierta con el editor.

---

### Task 1: cerrar la última pestaña cierra TermIA

**Files:**
- Modify: `src/renderer/src/state/store.ts` (quitar `replaceLastTab`, `replacedAt`, `REPLACEMENT_GRACE_MS`; `removeConsole` y `closeEditor` llaman `window.termia.app.closeWindow()` con la tira vacía; `byShell` desaparece)
- Modify: `src/main/index.ts` (comentarios de `closingWithoutTabs` y `closeWindow`: la interfaz cierra al quedar sin pestañas)
- Test: `tests/unit/store.test.ts`, `tests/e2e/consoles.spec.ts`
- Docs: `README.md` (Rutas y pestañas), `docs/superpowers/specs/2026-11-20-prototipo-1-design.md` (una sola ventana)

- [ ] **Step 1: cambiar las pruebas unitarias.** Reemplazar las cuatro pruebas del reemplazo por:
  - `una shell que sale con 0 en la última pestaña cierra la ventana`: `addConsole()`, `handleExit('id-1', 0)` → `consoles` vacío, `closeWindow` llamado, `spawn` llamado una sola vez.
  - `cerrar a mano la última consola cierra la ventana`: `closeConsole('id-1')` → `closeWindow` llamado.
  - `cerrar la última consola con un editor abierto no cierra la ventana`: `addConsole()`, `openFile('/r', 'a.txt')`, `closeConsole('id-1')` → `closeWindow` no llamado, `tabOrder` = el editor.
- [ ] **Step 2:** `npx vitest run tests/unit/store.test.ts` → fallan las tres.
- [ ] **Step 3:** implementar en el store.
- [ ] **Step 4:** `npx vitest run tests/unit/store.test.ts` → pasan.
- [ ] **Step 5: de punta a punta.** Reemplazar `exit en la última pestaña deja TermIA abierta…` y `la X de la última pestaña deja TermIA abierta…` por `exit en la última pestaña cierra la app` y `la X de la última pestaña cierra la app` (esperan `app.waitForEvent('close')`). Correr `npx playwright test tests/e2e/consoles.spec.ts` tras `npm run build`.
- [ ] **Step 6:** actualizar README y spec; commit `feat: cerrar la última consola vuelve a cerrar TermIA`.

### Task 2: interlineado de la consola

**Files:** Modify `src/renderer/src/terminal/TerminalView.tsx` (`lineHeight: 1.25` en las opciones de `Terminal`).

- [ ] **Step 1:** agregar la opción. **Step 2:** `npm run typecheck`. **Step 3:** commit `feat: más interlineado en la consola`.

### Task 3: Historial y Consolas

**Files:**
- Create: `src/renderer/src/components/ContextMenu.tsx` — `ContextMenu({ x, y, label, onClose, className?, children })`: el contenedor `.route-menu` con la posición acotada (`clampMenuPosition`), cierre con Escape y con un clic fuera. `RouteMenu` y `SecretsMenu` (si usa lo mismo) pasan a usarlo.
- Create: `src/renderer/src/components/routes/RecentMenu.tsx` — `RecentMenu({ path, x, y, onClose })`: «Abrir en esta consola» (`appStore.openRoute(path, true)`) y «Agregar a Favoritas» (`window.termia.routes.addFavorite(path)`).
- Modify: `RoutesView.tsx` (título `HISTORIAL`, sin el +, clic derecho en recientes abre `RecentMenu`; texto sin favoritas: «Con clic derecho en una reciente la agregas a Favoritas.»), `ActivityBar.tsx` (label «Historial», ícono de reloj con flecha; label «Consolas»), `ConsolesView.tsx` (título `CONSOLAS`, aria-label «Consolas»), comentario de `styles.css`.
- Remove: `pickFavorite` de `src/shared/api.ts`, `src/preload/index.ts`, `src/main/ipc.ts` (y el parámetro `pickFolder` de `registerRoutesIpc`), su uso en `src/main/index.ts`, `TERMIA_PICK_FOLDER` de `src/main/testOverrides.ts`, `tests/unit/testOverrides.test.ts` y `tests/e2e/helpers.ts`.
- Test: `tests/e2e/routes.spec.ts`, `tests/e2e/views.spec.ts`, `tests/e2e/gitlab.spec.ts`, `tests/e2e/explorer.spec.ts` (nombres de botones).

- [ ] **Step 1: pruebas de punta a punta.** `addDemoFavorite` agrega con clic derecho en la reciente → «Agregar a Favoritas». Borrar las tres pruebas del +. Nuevas: `Historial no tiene el botón para agregar` (no existe un botón «Agregar ruta favorita»; el título dice «HISTORIAL») y `clic derecho en una reciente la agrega a Favoritas`. Cambiar `{ name: 'Rutas' }` → `'Historial'` y `'Consolas abiertas'` → `'Consolas'` (con `exact: true` donde choque con «Nueva consola»).
- [ ] **Step 2:** implementar. **Step 3:** `npm run typecheck && npm test`, luego `npm run build` y las e2e de rutas, vistas, gitlab y explorer.
- [ ] **Step 4:** README (vistas, Historial, sin +); commit `feat: Rutas pasa a Historial, sin el +, y Consolas abiertas a Consolas`.

### Task 4: colores sin choques

**Files:**
- Modify: `src/shared/palette.ts` — `assignProjectColors(roots: readonly string[], overrides: Readonly<Record<string, PaletteColor>>, remembered: Readonly<Record<string, PaletteColor>>): Record<string, PaletteColor>`.
- Modify: `src/renderer/src/state/store.ts` — estado `projectColors: Readonly<Record<string, PaletteColor>>`; función exportada `projectColorOf(s: AppState, root: string): PaletteColor` (= `s.projectColors[root] ?? colorForProject(root, s.colorOverrides)`).
- Modify: `TabStrip.tsx`, `ConsolesView.tsx`, `RoutesView.tsx` — usan `projectColorOf`.
- Test: `tests/unit/palette.test.ts`, `tests/unit/store.test.ts`, `tests/e2e/tabs.spec.ts`.

Algoritmo de `assignProjectColors` (`roots` viene en orden de prioridad):
1. Los colores elegidos (`overrides`) de los `roots` quedan tomados primero.
2. Para cada root sin elegido, en orden: `remembered[root]` si está libre; si no, el del hash (`colorForProject(root, {})`) si está libre; si no, el primer libre recorriendo `PALETTE` desde el índice del hash; si no queda ninguno, el del hash.

En el store, después de cada `setState`: raíces abiertas = `project.root` de las consolas + `root` de los editores, sin repetir. Orden = las que ya tenían color asignado en el cálculo anterior (en ese orden), después las nuevas en orden de la tira. `remembered` = memoria de la sesión (todo color asignado alguna vez). `projectColors` solo se reemplaza si cambió algo (el selector debe devolver la misma referencia).

- [ ] **Step 1: pruebas de `assignProjectColors`:**
  - dos raíces cuyo hash da el mismo color reciben colores distintos (buscar dos raíces que choquen con `colorForProject` dentro de la prueba);
  - el color elegido manda y una raíz automática que lo tenía se mueve;
  - una raíz con `remembered` libre lo conserva aunque su hash sea otro;
  - con 9 raíces, las 8 primeras tienen los 8 colores y la novena el de su hash.
- [ ] **Step 2: prueba del store:** dos consolas en proyectos cuyo hash choca tienen `projectColorOf` distinto; al cerrar la primera, la segunda conserva el suyo.
- [ ] **Step 3:** correr (fallan), implementar, correr (pasan).
- [ ] **Step 4: e2e:** ajustar `tabs.spec.ts`, que compara con `colorForProject`: con dos proyectos distintos, colores distintos; con dos consolas del mismo proyecto, el mismo.
- [ ] **Step 5:** commit `feat: dos proyectos abiertos ya no comparten color`.

### Task 5: color guardado por proyecto

**Files:**
- Modify: `src/shared/types.ts` — `RoutesSnapshot` suma `colors: Record<string, PaletteColor>`.
- Modify: `src/main/store/RoutesStore.ts` — `colors.json` (validado: rutas absolutas → color de la paleta); `setColor(path: string, color: PaletteColor | null): Promise<RoutesSnapshot>`: si la ruta es favorita, cambia `favorite.color` y borra la entrada del mapa; si no, la pone o la borra (con null) en el mapa.
- Modify: `src/shared/api.ts`, `src/preload/index.ts`, `src/main/ipc.ts` — canal `routes:setColor` (ruta absoluta, color validado o null).
- Modify: `store.ts` — `overridesFrom` suma el mapa (las favoritas con color mandan); `setProjectColor(root: string, color: PaletteColor | null): void` llama `window.termia.routes.setColor`.
- Test: `tests/unit/RoutesStore.test.ts`, fakes de `routes` en pruebas unitarias que devuelven `RoutesSnapshot`.

- [ ] **Step 1: pruebas del `RoutesStore`:** `setColor` de una ruta no favorita se guarda y sobrevive a un `RoutesStore` nuevo sobre la misma carpeta; con null se borra; de una favorita cambia su `color` y no deja entrada en el mapa; un color fuera de la paleta se rechaza; un `colors.json` inválido se lee como `{}`.
- [ ] **Step 2:** correr (fallan), implementar, correr (pasan), `npm run typecheck`.
- [ ] **Step 3:** commit `feat: el color elegido para un proyecto se guarda`.

### Task 6: fijar consolas

**Files:**
- Modify: `src/renderer/src/state/consoleState.ts` — `pinned: boolean` (inicial `false`).
- Modify: `store.ts` — `togglePin(id: ConsoleId): void`. Fijar: la pestaña pasa al final del bloque de fijadas, al principio de la tira. Desfijar: pasa justo después del bloque de fijadas. `openFile` inserta en `max(activa + 1, cantidad de fijadas)`.
- Modify: `consolesGrouping.ts` — las fijadas van primero en un grupo `{ key: 'pinned', name: 'Fijadas', root: null }`, fuera de los grupos por proyecto.
- Modify: `TabStrip.tsx` y `ConsolesView.tsx` — ícono de alfiler (`data-testid="pin"`) en las fijadas.
- Test: `tests/unit/store.test.ts`, `tests/unit/consolesGrouping.test.ts`.

- [ ] **Step 1: pruebas:** con tres consolas, fijar la tercera la deja primera en `tabOrder`; fijar luego la segunda queda segunda; desfijar la primera la deja después de las fijadas; un editor abierto con una fijada activa queda después del bloque de fijadas; `groupConsolesByProject` pone las fijadas en «Fijadas» primero y no las repite en su proyecto.
- [ ] **Step 2:** correr (fallan), implementar, correr (pasan).
- [ ] **Step 3:** commit `feat: fijar consolas`.

### Task 7: menú de la consola y botones al pasar el mouse

**Files:**
- Create: `src/renderer/src/components/consoles/ConsoleMenu.tsx` — `ConsoleMenu({ console, x, y, onClose, onRename })` sobre `ContextMenu`, con estos botones en orden: «Fijar pestaña» / «Desfijar pestaña», «Copiar rama» (deshabilitado sin rama), «Copiar carpeta» (deshabilitado sin cwd), «Renombrar pestaña», «Cerrar pestaña» (`appStore.requestClose`), y la fila de colores solo con proyecto: un `swatch` por color de la paleta («Color rosa»…, seleccionado el elegido) y «Color automático». Copiar usa `window.termia.app.copyText`. Los nombres de color salen de un `COLOR_NAMES` compartido (moverlo de `RouteMenu.tsx` a `src/shared/palette.ts`).
- Modify: `ConsolesView.tsx` — la fila pasa a `<li><div class="console-row">` con el botón principal (`data-testid="console-row"`, igual que hoy) y, a su derecha, `.console-row__actions` con ⋮ («Opciones de la consola …») y × («Cerrar la consola …»), visibles con `:hover`, `:focus-within` o con su menú abierto. Clic derecho en la fila abre el menú. «Renombrar pestaña» muestra un campo en la fila («Nombre de la consola»), con Enter, Escape y blur como en la pestaña.
- Modify: `TabStrip.tsx` — clic derecho en una pestaña de consola abre el mismo menú; «Renombrar pestaña» abre el campo de la pestaña.
- Modify: `styles.css`.
- Test: `tests/e2e/views.spec.ts` (o `consoles.spec.ts`).

- [ ] **Step 1: pruebas de punta a punta:**
  - `el × de una fila de Consolas cierra esa consola` (dos consolas → una);
  - `el ⋮ de una fila abre el menú y Fijar pestaña la pasa primero` (tres pestañas, fijar la última → es la primera de la tira y tiene `data-testid="pin"`);
  - `el color del menú pinta las pestañas del proyecto` (consola en un repo, ⋮ → «Color rosa» → `tab-color` en `rgb(247, 143, 179)`; tras reiniciar con la misma carpeta de datos, sigue rosa);
  - `Renombrar pestaña desde la fila cambia el nombre`;
  - `clic derecho en una pestaña abre el menú de la consola`.
- [ ] **Step 2:** implementar. **Step 3:** `npm run typecheck && npm test && npm run build`, y las e2e nuevas.
- [ ] **Step 4:** README (vista Consolas y su menú); commit `feat: menú de la consola, × al pasar el mouse y fijar desde la lista`.

### Task 8: verificación, registro e instalación

- [ ] Correr todo: `npm run typecheck`, `npm test`, `npm run test:e2e`. Todo en verde.
- [ ] Revisión final del diff de la rama con un revisor nuevo; corregir lo importante.
- [ ] Grep de nombres prohibidos sobre el diff (no se copia aquí).
- [ ] Registro privado `docs/privado/2026-11-23-consolas-y-historial-registro.md` y estado en `CLAUDE.md`.
- [ ] Compilar en `release-staging`, `npm run test:packaged` y fuses con `TERMIA_RELEASE_DIR=release-staging`; solo con todo en verde, pedir al usuario que cierre TermIA, reemplazar `release-next` y abrirla.
