# Plegar y desplegar en la vista GitLab: plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** que los grupos de consola y los repos de la vista GitLab se plieguen y desplieguen, con la consola activa abierta, un resumen al estar plegados y lo elegido a mano recordado.

**Architecture:** un módulo de estado en la interfaz (`gitlabFolding.ts`) guarda lo elegido a mano en `localStorage`, con funciones puras sobre un almacenamiento inyectable (como `sidebarWidth.ts`) y un hook con `useSyncExternalStore`. Los resúmenes y la búsqueda de un pipeline van en `gitlabFormat.ts`. `ConsoleGroup`, `RepoBlock` y `GitlabView` los usan.

**Tech Stack:** React 19, TypeScript, vitest (unitarias, entorno node), Playwright con Electron (e2e).

**Spec:** `docs/superpowers/specs/2026-12-03-gitlab-plegar-design.md`

## Global Constraints

- Todo el texto en español, con ortografía completa.
- Un grupo sin tocar: abierto si una de sus consolas es la activa, plegado si no. Tocado a mano, manda lo elegido (por carpeta).
- Un repo sin tocar: abierto. Tocado a mano, manda lo elegido (por carpeta y repo).
- Tope de lo recordado: 200 carpetas y 400 repos, sale lo tocado hace más tiempo.
- Sin almacenamiento o con algo ilegible, todo queda sin tocar; nunca se rompe la vista.
- La × de un repo queda fuera del botón de plegar.
- Nada personal ni corporativo en lo publicado (grep de nombres prohibidos antes de cada commit).

## Review Focus

- Cambiar de consola activa: un grupo sin tocar la sigue; uno tocado no cambia. (e2e de la tarea 3)
- `localStorage` sin datos, con JSON roto o que lanza al leer o guardar: la vista funciona con los valores por defecto. (unitarias de la tarea 1)
- Un aviso o la barra de estado apuntan a un pipeline que es fila de un grupo o repo plegados: se abren los dos y el pipeline queda desplegado. Si no es fila, va al bloque de arriba sin tocar los grupos. (e2e y unitaria de `locatePipeline`)
- Un grupo plegado con repos diferidos («y N repos más»): el resumen cuenta todos sus repos y nada del cuerpo se ve. (unitaria de `groupSummary`)
- Rutas de carpeta con espacios, tildes o «/» y nombres de proyecto con grupos anidados como claves: se guardan y se leen igual. (unitaria de ida y vuelta)

---

### Task 1: el estado de lo plegado

**Files:**
- Create: `src/renderer/src/state/gitlabFolding.ts`
- Test: `tests/unit/gitlabFolding.test.ts`

**Interfaces:**
- Produces:
  - `interface FoldStorage { getItem(key: string): string | null; setItem(key: string, value: string): void }`
  - `interface Folds { groups: ReadonlyMap<string, boolean>; repos: ReadonlyMap<string, boolean> }` (true = abierto; la clave de un repo es `${folder}\u0000${project}`)
  - `readFolds(storage: FoldStorage | null): Folds`, `saveFolds(storage: FoldStorage | null, f: Folds): void`
  - `withGroup(f: Folds, folder: string, open: boolean): Folds`, `withRepo(f: Folds, folder: string, project: string, open: boolean): Folds` (lo tocado pasa al final; aplican el tope)
  - `isGroupOpen(f: Folds, folder: string, active: boolean): boolean`, `isRepoOpen(f: Folds, folder: string, project: string): boolean`
  - `useGitlabFolds(): Folds`, `setGroupOpen(folder: string, open: boolean): void`, `setRepoOpen(folder: string, project: string, open: boolean): void` (leen `window.localStorage` al primer uso y guardan en cada cambio)
  - Clave de almacenamiento: `termia.gitlabPlegado`, con `{ "grupos": [[carpeta, abierto], …], "repos": [[clave, abierto], …] }` (listas para conservar el orden).

- [ ] **Step 1: Escribir las pruebas que fallan**

```ts
it('un grupo sin tocar sigue a la consola activa; tocado, manda lo elegido', () => {
  let f = readFolds(null)
  expect(isGroupOpen(f, '/u/a', true)).toBe(true)
  expect(isGroupOpen(f, '/u/a', false)).toBe(false)
  f = withGroup(f, '/u/a', false)
  expect(isGroupOpen(f, '/u/a', true)).toBe(false)
  f = withGroup(f, '/u/b', true)
  expect(isGroupOpen(f, '/u/b', false)).toBe(true)
})
it('un repo sin tocar está abierto; plegado se recuerda por carpeta y repo', () => {
  const f = withRepo(readFolds(null), '/u/a', 'g/p', false)
  expect(isRepoOpen(f, '/u/a', 'g/p')).toBe(false)
  expect(isRepoOpen(f, '/u/b', 'g/p')).toBe(true)
  expect(isRepoOpen(f, '/u/a', 'g/otro')).toBe(true)
})
it('se guarda y se vuelve a leer igual, con rutas y proyectos raros', () => {
  const mem = fakeStorage()
  let f = withGroup(readFolds(mem), '/Users/ana/Mis repos/ñandú', true)
  f = withRepo(f, '/Users/ana/Mis repos/ñandú', 'grupo/sub/proyecto.x', false)
  saveFolds(mem, f)
  const back = readFolds(mem)
  expect(isGroupOpen(back, '/Users/ana/Mis repos/ñandú', false)).toBe(true)
  expect(isRepoOpen(back, '/Users/ana/Mis repos/ñandú', 'grupo/sub/proyecto.x')).toBe(false)
})
it('algo ilegible, con otra forma, o un almacenamiento que lanza: todo sin tocar', () => {
  for (const raw of ['{roto', '"texto"', '{"grupos":"x","repos":[[1,true],["a"]]}']) {
    const f = readFolds(fakeStorage({ 'termia.gitlabPlegado': raw }))
    expect(f.groups.size + f.repos.size).toBe(0)
  }
  const throwing = { getItem: () => { throw new Error('x') }, setItem: () => { throw new Error('x') } }
  expect(readFolds(throwing).groups.size).toBe(0)
  expect(() => saveFolds(throwing, withGroup(readFolds(null), '/u/a', true))).not.toThrow()
})
it('tiene tope: 200 carpetas y 400 repos, y sale lo tocado hace más tiempo', () => {
  let f = readFolds(null)
  for (let i = 0; i < 201; i++) f = withGroup(f, `/u/${i}`, true)
  expect(f.groups.size).toBe(200)
  expect(f.groups.has('/u/0')).toBe(false)
  f = withGroup(f, '/u/1', false) // tocarla de nuevo la pasa al final
  for (let i = 0; i < 401; i++) f = withRepo(f, '/u/a', `g/${i}`, false)
  expect(f.repos.size).toBe(400)
  expect(isRepoOpen(f, '/u/a', 'g/0')).toBe(true)
})
```

`fakeStorage(init = {})` es un `Map` con `getItem`/`setItem`, definido en el archivo de prueba.

- [ ] **Step 2: Correrlas y verlas fallar**

Run: `npx vitest run tests/unit/gitlabFolding.test.ts`
Expected: FAIL, el módulo no existe.

- [ ] **Step 3: Implementar `gitlabFolding.ts`**

Las funciones puras no mutan: devuelven `Folds` nuevos. El hook sigue el patrón de `gitlabActivity.ts` (estado del módulo, `listeners`, `useSyncExternalStore`). `setGroupOpen`/`setRepoOpen` calculan con `withGroup`/`withRepo`, guardan con `saveFolds(window.localStorage)` (envuelto en try, como `PaneResizer.storage()`) y avisan a los suscriptores.

- [ ] **Step 4: Correrlas y verlas pasar**

Run: `npx vitest run tests/unit/gitlabFolding.test.ts` y `npx tsc --noEmit -p tsconfig.web.json`
Expected: PASS, sin errores de tipos.

- [ ] **Step 5: Commit** — `feat: el estado de lo plegado en la vista GitLab, recordado en la interfaz`

### Task 2: resúmenes y dónde está un pipeline

**Files:**
- Modify: `src/renderer/src/components/gitlab/gitlabFormat.ts`
- Test: `tests/unit/gitlabFormat.test.ts`

**Interfaces:**
- Produces:
  - `groupSummary(g: GitlabConsoleGroup): string`: cuenta todos los repos del grupo (también los diferidos); de los pipelines de los repos no diferidos (los de sus MRs, los de su lista y el de la rama, sin repetir), los que fallaron (`failed`) y los que corren (`isActive`). Sin fallas ni corriendo y con algún pipeline, agrega `✓`.
  - `repoSummary(r: GitlabRepoBlock): string`: sin clon → `No se encontró el clon`; con error → el error; sin MRs ni pipelines → `Nada en movimiento`. Si no: cada MR como `<glifo de su pipeline> !iid` (sin pipeline, `!iid`), después `N pipeline(s)` de la lista con sus fallas y los que corren, y la línea de seguridad (`securityLine`) del primer pipeline que la tenga, mirando primero los de los MRs.
  - `locatePipeline(groups: readonly GitlabConsoleGroup[], projectId: number, pipelineId: number): { folder: string; projectPath: string } | null`: solo filas (pipelines de MRs y de la lista) de repos no diferidos.

- [ ] **Step 1: Escribir las pruebas que fallan**

```ts
it('groupSummary: repos, fallas y los que corren', () => {
  expect(groupSummary(grp([repo({ mrs: [mrWith(pl(40, 'failed'))] }), repo({ pipelines: [pl(41, 'running')] }), repo({})]))).toBe('3 repos · ✗ 1 falló · ⟳ 1 corriendo')
  expect(groupSummary(grp([repo({ pipelines: [pl(1, 'failed'), pl(2, 'failed')] })]))).toBe('1 repo · ✗ 2 fallaron')
  expect(groupSummary(grp([repo({ pipelines: [pl(1, 'success')], branchPipeline: pl(1, 'success') }), repo({})]))).toBe('2 repos · ✓')
  expect(groupSummary(grp([repo({}), repo({ deferred: true })]))).toBe('2 repos')
})
it('repoSummary: sus MRs, sus pipelines y la seguridad en una línea', () => {
  const sec = { critical: 0, high: 0, medium: 1, low: 0 }
  expect(repoSummary(repo({ mrs: [mrWith({ ...pl(40, 'success'), security: sec }, 43)], pipelines: [pl(1, 'success'), pl(2, 'success'), pl(3, 'success'), pl(4, 'success')] }))).toBe('✓ !43 · 4 pipelines · 1 media')
  expect(repoSummary(repo({ pipelines: [pl(1, 'failed')] }))).toBe('1 pipeline · ✗ 1 falló')
  expect(repoSummary(repo({ mrs: [mrWith(null, 7)] }))).toBe('!7')
  expect(repoSummary(repo({}))).toBe('Nada en movimiento')
  expect(repoSummary(repo({ missing: true }))).toBe('No se encontró el clon')
  expect(repoSummary(repo({ error: 'No se pudo leer este proyecto' }))).toBe('No se pudo leer este proyecto')
})
it('locatePipeline da la carpeta y el repo de una fila, y null para el de la barra de estado o un diferido', () => {
  // grupos /u/a (repo g/a con el MR del pipeline 40 y el de la rama 30) y /u/b (g/b diferido con el 50)
  expect(locatePipeline(groups, 7, 40)).toEqual({ folder: '/u/a', projectPath: 'g/a' })
  expect(locatePipeline(groups, 7, 30)).toBeNull()
  expect(locatePipeline(groups, 7, 50)).toBeNull()
})
```

Los ayudantes `pl`, `repo`, `mrWith` y `grp` arman los objetos con valores por defecto, como en las pruebas que ya existen en ese archivo.

- [ ] **Step 2: Correrlas y verlas fallar**

Run: `npx vitest run tests/unit/gitlabFormat.test.ts`
Expected: FAIL, las funciones no existen.

- [ ] **Step 3: Implementar las tres funciones en `gitlabFormat.ts`**

- [ ] **Step 4: Correrlas y verlas pasar**

Run: `npx vitest run tests/unit/gitlabFormat.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit** — `feat: resúmenes de grupos y repos plegados, y dónde está un pipeline`

### Task 3: plegar en la vista

**Files:**
- Modify: `src/renderer/src/components/gitlab/ConsoleGroup.tsx`, `RepoBlock.tsx`, `GitlabView.tsx`
- Modify: `src/renderer/src/styles.css`, `README.md` (sección GitLab)
- Test: `tests/e2e/gitlab.spec.ts`
- Rehacer: `docs/capturas/*.png` con `playwright.capturas.config.ts`

**Interfaces:**
- Consumes: todo lo de las tareas 1 y 2.
- Produces: `ConsoleGroup({ group, active })`; atributos `data-open` en `gitlab-group` y `gitlab-repo`; `data-testid` nuevos `gitlab-group-toggle`, `gitlab-group-summary`, `gitlab-repo-toggle` y `gitlab-repo-summary`.

- [ ] **Step 1: Escribir las e2e que fallan**

```ts
test('GitLab: con dos consolas, el grupo de la activa va abierto y el otro plegado con su resumen; lo tocado a mano se recuerda', ...)
// api-pagos (repoWorld) y una segunda consola en grupo/web (proyecto 3), que queda activa.
// - web: data-open="true"; api-pagos: data-open="false" y su resumen contiene «1 repo».
// - Al activar la pestaña de api-pagos, sin tocar nada: api-pagos abierto, web plegado.
// - Se pliega api-pagos a mano y se activa web: api-pagos sigue plegado.
// - Se va a Historial y se vuelve: lo mismo.

test('GitLab: un repo plegado muestra su resumen en una línea y se recuerda', ...)
// En api-pagos: plegar el repo → gitlab-repo-summary contiene «!5» y no se ve gitlab-mr;
// la × sigue a la vista. Historial y vuelta: sigue plegado. Desplegar: vuelve gitlab-mr.

test('GitLab: el clic en un aviso abre el grupo y el repo plegados de su pipeline', ...)
// Se pliega el repo api-pagos; el pipeline 40 del MR !5 falla con Actualizar; clic en el aviso
// → el repo queda abierto y gitlab-pipeline[data-pipeline="40"] trae su detalle.
```

- [ ] **Step 2: Compilar, correrlas y verlas fallar**

Run: `npm run build && npx playwright test tests/e2e/gitlab.spec.ts -g "plegado|plegados" --retries=0`
Expected: FAIL, no hay `data-open` ni botones para plegar.

- [ ] **Step 3: Implementar**

- `ConsoleGroup`: el encabezado entero es un botón (`gitlab__group-toggle`, `aria-expanded`) con ▾/▸, el punto, el nombre y la cantidad de consolas; plegado agrega `groupSummary`. El cuerpo (repos, «y N repos más», «+ Seguir otro repo…») va solo abierto.
- `RepoBlock`: el nombre y la rama van en un botón (`gitlab__repo-toggle`, `aria-expanded`) con ▾/▸; la × aparte. Plegado muestra `repoSummary` en lugar del cuerpo.
- `GitlabView`: pasa `active` a cada grupo. Ante un `reveal`, con `locatePipeline` abre su grupo y su repo si estaban plegados (solo entonces, para no fijar como tocado lo que ya estaba abierto).
- Estilos: el chevron, los botones sin borde ni fondo como `.gitlab__mr`, y el resumen en gris.
- README: una línea en la sección GitLab sobre plegar y desplegar.

- [ ] **Step 4: Correr las e2e de GitLab y verlas pasar**

Run: `npm run build && npx playwright test tests/e2e/gitlab.spec.ts`
Expected: todas pasan.

- [ ] **Step 5: Rehacer las capturas y mirarlas**

Run: `npx playwright test -c playwright.capturas.config.ts`
Expected: `docs/capturas/gitlab.png` muestra el grupo activo abierto; revisarla a ojo.

- [ ] **Step 6: Commit** — `feat: plegar y desplegar los grupos y los repos de la vista GitLab`
