# Atajos del editor en la barra de estado: plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** con un editor activo, la barra de estado muestra ⌘S Guardar · ⌘W Cerrar · ⌘F Buscar · ⌘Z Deshacer, y cada uno funciona también con un clic.

**Architecture:** un componente nuevo, `EditorShortcuts`, va en la rama del editor de `StatusBar`. Usa los mismos caminos que el teclado: `appStore.saveEditor` y `appStore.requestCloseEditor`, más `openSearchPanel` y `undo` de CodeMirror sobre la vista que guarda el registro de editores. Para la ventana angosta basta CSS: un contenedor que se encoge primero y deja pasar a una segunda fila, oculta, los atajos que no caben.

**Tech Stack:** React 19, CodeMirror 6 (`@codemirror/commands`, `@codemirror/search`), Playwright para las pruebas de punta a punta.

**Spec:** `docs/superpowers/specs/2026-12-02-atajos-del-editor-design.md`

## Global Constraints

- Textos exactos: «Guardar», «Cerrar», «Buscar», «Deshacer». Atajos con el símbolo de macOS: «⌘S», «⌘W», «⌘F», «⌘Z».
- Orden fijo: Guardar, Cerrar, Buscar, Deshacer.
- Solo con un editor activo. La barra de las consolas no cambia.
- Todo el texto visible y los comentarios van en español, con ortografía completa.

## Review Focus

- **Archivo que no se puede editar** (más de 2 MB, binario o ilegible). No hay vista que guardar, buscar ni deshacer, así que solo aparece ⌘W Cerrar. Lo prueba la Task 1.
- **Cerrar con cambios sin guardar:** pide la misma confirmación que ⌘W. Lo prueba la Task 1.
- **El foco después de un clic:** tras Deshacer o Guardar, lo que se escribe llega al editor y no al botón. Lo prueba la Task 1.
- **Cambiar a una consola:** los atajos desaparecen y la barra vuelve a mostrar lo de la consola. Lo prueba la Task 1.
- **Ventana angosta:** los atajos se esconden enteros, de derecha a izquierda, y el nombre del archivo y el cursor se siguen leyendo completos. Lo prueba la Task 2.

---

### Task 1: Atajos con clic en la barra del editor

**Files:**
- Create: `src/renderer/src/components/EditorShortcuts.tsx`
- Modify: `src/renderer/src/components/StatusBar.tsx` (rama `if (editor)`)
- Modify: `src/renderer/src/styles.css` (junto a `.statusbar__explain`)
- Modify: `README.md` (sección «Editor», primer párrafo)
- Test: `tests/e2e/editor.spec.ts`

**Interfaces:**
- Consumes: `getEditor(id)`, `focusEditor(id)`, `subscribeEditors`, `editorsVersion` de `src/renderer/src/editor/registry.ts`; `appStore.saveEditor(id)`, `appStore.requestCloseEditor(id)` y el `dirty` del editor en el estado (`src/renderer/src/state/store.ts`).
- Produces: `export function EditorShortcuts(p: { id: EditorId; dirty: boolean }): React.JSX.Element`. El DOM queda así: un contenedor `.statusbar__shortcuts` con `data-testid="statusbar-shortcuts"`, y cada botón con `data-testid="statusbar-shortcut"`, `data-action="save" | "close" | "search" | "undo"`, `aria-keyshortcuts` (`Meta+S`, `Meta+W`, `Meta+F`, `Meta+Z`), un `title` como «Guardar (⌘S)» y el atajo en un `<kbd>`. Guardar lleva `data-pending="true"` cuando `dirty` es verdadero. La Task 2 usa esas clases y esos atributos.

- [ ] **Step 1: Escribir las pruebas que fallan**

Van al final de `tests/e2e/editor.spec.ts` y usan los helpers del archivo (`makeProject`, `openExplorer`, `openFile`, `focusEditorStart`, `editorTab`, `LINES`, `CONSOLE_TABS`).

```ts
const SHORTCUT = '[data-testid="statusbar-shortcut"]'
const shortcut = (win: Page, action: string) => win.locator(`${SHORTCUT}[data-action="${action}"]`)

test('con un editor activo, la barra muestra los atajos; con la consola activa, no', async () => {
  // abrir src/a.ts:
  await expect(win.locator(SHORTCUT)).toHaveText(['⌘SGuardar', '⌘WCerrar', '⌘FBuscar', '⌘ZDeshacer'])
  await expect(shortcut(win, 'save')).toHaveAttribute('aria-keyshortcuts', 'Meta+S')
  await expect(shortcut(win, 'save')).toHaveAttribute('title', 'Guardar (⌘S)')
  // clic en la pestaña de la consola:
  await expect(win.locator(SHORTCUT)).toHaveCount(0)
  await expect(win.getByTestId('statusbar-cwd')).toBeVisible()
})

test('los clics hacen lo mismo que los atajos: Guardar escribe el disco, Deshacer deshace y lo escrito después sigue llegando al editor', async () => {
  // abrir src/a.ts, focusEditorStart, escribir 'uno ':
  await expect(shortcut(win, 'save')).toHaveAttribute('data-pending', 'true')
  await shortcut(win, 'save').click()
  await expect(editorTab(win)).toHaveAttribute('data-dirty', 'false')
  await expect(shortcut(win, 'save')).not.toHaveAttribute('data-pending', 'true')
  expect(readFileSync(join(dir, 'src', 'a.ts'), 'utf8')).toBe('uno ' + A_TS)
  // escribir 'dos', clic en Deshacer:
  await shortcut(win, 'undo').click()
  await expect(win.locator(LINES).first()).toHaveText('uno export const a = 1')
  await win.keyboard.type('tres ')
  await expect(win.locator(LINES).first()).toContainText('tres ')
})

test('Buscar abre la búsqueda del editor con el foco en su campo', async () => {
  // abrir src/a.ts, clic en Buscar:
  await expect(win.locator('[data-testid="editor"][data-active="true"] .cm-search input[name="search"]')).toBeFocused()
})

test('Cerrar con cambios sin guardar pide la misma confirmación que ⌘W', async () => {
  // abrir src/a.ts, escribir 'x', clic en Cerrar:
  // la confirmación de cierre del editor aparece (la misma que usa la prueba de ⌘W sobre un editor sucio);
  // Cancelar la deja abierta; Cerrar en una pestaña limpia la cierra sin preguntar.
})

test('un archivo que no se puede editar solo ofrece Cerrar', async () => {
  // abrir grande.txt; esperar editor-blocked:
  await expect(win.locator(SHORTCUT)).toHaveText(['⌘WCerrar'])
})
```

En Cerrar, buscar la confirmación con el mismo selector que la prueba «⌘W sobre un editor sucio pide confirmación…» (línea 285 de hoy). No hay que inventar otro.

- [ ] **Step 2: Correrlas y ver que fallan**

Run: `npm run build && ./node_modules/.bin/playwright test tests/e2e/editor.spec.ts -g "atajos|los clics|Buscar abre|Cerrar con cambios|solo ofrece Cerrar"`
Expected: las 5 fallan porque no existe `statusbar-shortcut`.

- [ ] **Step 3: Implementar `EditorShortcuts` y ponerlo en `StatusBar`**

- **Lugar en `StatusBar`:** va entre el archivo y el cursor, con un `statusbar__spacer` a cada lado: `file · spacer · shortcuts · spacer · cursor`.
- **Si hay vista:** la existencia de la vista se lee con `useSyncExternalStore(subscribeEditors, editorsVersion)` y `getEditor(id)`. Sin vista (cargando o bloqueado), solo se muestra Cerrar.
- **Al hacer clic:**
  - Guardar: `void appStore.saveEditor(id)` y luego `focusEditor(id)`.
  - Cerrar: `appStore.requestCloseEditor(id)`.
  - Buscar: `openSearchPanel(view)`.
  - Deshacer: `undo(view)` y luego `focusEditor(id)`.
- **El foco del editor:** cada botón lleva `onMouseDown={(e) => e.preventDefault()}`, así el clic no le quita al editor el foco ni la selección.

CSS:
- `.statusbar__shortcut`: botón sin borde ni fondo, del color `var(--text-2)`, `font: inherit` y `line-height: 16px`; con hover, `var(--bg-hover)`.
- `.statusbar__key`: `var(--font-mono)` y `var(--muted)`.
- `[data-pending="true"]`: color `var(--claude)`.

- [ ] **Step 4: Correr las pruebas y ver que pasan**

Run: el mismo comando del Step 2, más el archivo completo (`./node_modules/.bin/playwright test tests/e2e/editor.spec.ts`).
Expected: todas pasan, incluidas las que ya existían.

- [ ] **Step 5: README**

En la sección «Editor», al final del primer párrafo: «La barra de abajo muestra los atajos (⌘S Guardar, ⌘W Cerrar, ⌘F Buscar, ⌘Z Deshacer), y cada uno también funciona con un clic.»

- [ ] **Step 6: Commit**

```bash
git add src/renderer/src/components/EditorShortcuts.tsx src/renderer/src/components/StatusBar.tsx src/renderer/src/styles.css README.md tests/e2e/editor.spec.ts
git commit -m "feat: la barra del editor muestra ⌘S Guardar, ⌘W Cerrar, ⌘F Buscar y ⌘Z Deshacer, también con clic"
```

### Task 2: En una ventana angosta, los atajos se esconden primero

**Files:**
- Modify: `src/renderer/src/styles.css` (`.statusbar__shortcuts`)
- Test: `tests/e2e/editor.spec.ts`

**Interfaces:**
- Consumes: `.statusbar__shortcuts` y `[data-testid="statusbar-shortcut"]` de la Task 1.
- Produces: nada nuevo.

- [ ] **Step 1: Escribir la prueba que falla**

```ts
test('en una ventana angosta, los atajos se esconden enteros, de derecha a izquierda, y el archivo y el cursor se leen completos', async () => {
  // abrir src/a.ts con el panel de herramientas abierto, y achicar la ventana:
  // app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(820, 600))
  const bar = await win.getByTestId('statusbar').boundingBox()
  const boxes = await win.locator(SHORTCUT).evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON()))
  const shown = boxes.map((b) => b.top >= bar.y && b.bottom <= bar.y + bar.height)
  // cada uno se ve entero o queda fuera, debajo de la barra; nunca a medias
  // al menos uno escondido, y los escondidos van al final: shown es [true…, false…]
  // statusbar-file: scrollWidth <= clientWidth; statusbar-cursor: entero dentro de la barra
})
```

El ancho de 820 se pensó para que, con la barra lateral y el panel de herramientas abiertos, no quepan los cuatro atajos. Si en la práctica caben todos, se achica hasta que la prueba falle por la razón correcta: que los atajos se corten a la mitad o empujen al cursor. No hay que achicar hasta que pase.

- [ ] **Step 2: Correrla y ver que falla**

Run: `npm run build && ./node_modules/.bin/playwright test tests/e2e/editor.spec.ts -g "ventana angosta"`
Expected: FAIL porque algún atajo queda cortado o el cursor sale de la barra.

- [ ] **Step 3: CSS de `.statusbar__shortcuts`**

```css
display: flex; flex-wrap: wrap; align-items: center; align-content: flex-start;
gap: 0 4px; height: 22px; min-width: 0; overflow: hidden;
flex: 0 100000 auto; /* se encoge antes que el nombre del archivo (flex-shrink 1) */
```

`.statusbar__shortcut` lleva `flex: 0 0 auto` y `height: 22px`. Así cada fila mide lo mismo que la barra, y lo que pasa a la segunda fila queda fuera de la vista.

- [ ] **Step 4: Correr la prueba y el archivo completo**

Run: `./node_modules/.bin/playwright test tests/e2e/editor.spec.ts`
Expected: todo pasa.

- [ ] **Step 5: Commit**

```bash
git add src/renderer/src/styles.css tests/e2e/editor.spec.ts
git commit -m "fix: en una ventana angosta, los atajos del editor se esconden antes que el archivo y el cursor"
```

### Cierre

- [ ] Pasan `npm run typecheck`, `npm test` y la e2e completa (`npm run test:e2e`), esta última sin tocar el mouse ni el teclado.
- [ ] Revisión final del diff. Después, `npm run instalar` con TermIA cerrada, que la deja en `/Applications/TermIA.app`.
