import type { DirListing } from '../../../shared/files'
import { isTooBroad } from '../../../shared/rootRules'
import { diskHashOf, editorsVersion, subscribeEditors } from '../editor/registry'
import { RootMemory } from './rootMemory'
import { subscribeTrees, treeFor, updateTree, visibleDirs, watchSetFor, withDenied, withEntries, type TreeState } from './explorerState'
import { appStore, panelRootOf, type AppState, type EditorTab } from './store'

// El proceso principal recalcula las carpetas de las consolas cuando le piden
// una que no conoce, así que una raíz recién abierta llega permitida. Por si la
// pidió justo mientras otra consulta estaba en curso, se reintenta una sola vez,
// pasado este tiempo, mientras la carpeta siga a la vista. Si la raíz sigue
// negada, el árbol lo dice.
const RETRY_MS = 500

// La raíz del árbol que se ve: el panel abierto en el Explorador, sobre una
// carpeta que no es demasiado amplia. null si no se ve ningún árbol.
export function explorerRootOf(s: AppState, home: string): string | null {
  if (!s.toolsPanel.visible || s.toolsPanel.view !== 'explorer') return null
  const root = panelRootOf(s)
  return root !== null && !isTooBroad(root, home) ? root : null
}

const key = (root: string, rel: string): string => `${root}\0${rel}`

// Carpetas desplegadas a la vista (raíz y ruta). Una que aparece se lista: al
// desplegarla, al volver a un proyecto o al abrir el panel.
let shown = new Set<string>()
// Número del último pedido de cada carpeta: una respuesta vieja no pisa a una nueva.
// Por raíz, y solo de las últimas raíces usadas.
const requests = new RootMemory<Map<string, number>>()

function nextRequest(root: string, rel: string): number {
  let byDir = requests.get(root)
  if (!byDir) requests.set(root, (byDir = new Map()))
  const n = (byDir.get(rel) ?? 0) + 1
  byDir.set(rel, n)
  return n
}

const isLatestRequest = (root: string, rel: string, n: number): boolean => requests.get(root)?.get(rel) === n

// Cuántas raíces tienen pedidos recordados (para las pruebas).
export function requestedRootCount(): number {
  return requests.size
}
let lastTree: TreeState | null = null
let lastEditors: EditorTab[] | null = null
let lastEditorsVersion = -1
let lastSent = ''
let started = false

async function loadDir(root: string, rel: string, attempt = 0): Promise<void> {
  const k = key(root, rel)
  const n = nextRequest(root, rel)
  let listing: DirListing
  try {
    listing = await window.termia.files.list(root, rel)
  } catch {
    return
  }
  if (!isLatestRequest(root, rel, n)) return
  if (listing.status === 'ok') {
    const entries = listing.entries
    const wasDenied = rel === '' && treeFor(root).denied
    updateTree(root, (s) => withEntries(rel === '' ? withDenied(s, false) : s, rel, entries))
    // Si antes se negó, la vigilancia también se pudo haber negado: se reenvía.
    if (attempt > 0 || wasDenied) resendWatch()
  } else if (listing.status === 'missing') {
    updateTree(root, (s) => withEntries(s, rel, null))
  } else if (attempt === 0) {
    setTimeout(() => {
      if (shown.has(k) && isLatestRequest(root, rel, n)) void loadDir(root, rel, 1)
    }, RETRY_MS)
  } else if (rel === '') {
    updateTree(root, (s) => withDenied(s, true))
  }
}

// «Reintentar» del árbol negado: vuelve a pedir la raíz.
export function retryRoot(root: string): void {
  void loadDir(root, '', 1)
}

function sync(): void {
  const s = appStore.getState()
  const root = explorerRootOf(s, window.termia.config.home)
  const tree = root === null ? null : treeFor(root)
  // Los hashes de los editores viven en su registro: leer o guardar los cambia.
  const version = editorsVersion()
  if (tree === lastTree && s.editors === lastEditors && version === lastEditorsVersion) return
  lastTree = tree
  lastEditors = s.editors
  lastEditorsVersion = version
  const dirs = tree ? visibleDirs(tree) : []
  const now = new Set(dirs.map((rel) => key(tree!.root, rel)))
  const appeared = tree ? dirs.filter((rel) => !shown.has(key(tree.root, rel))) : []
  shown = now
  for (const rel of appeared) void loadDir(tree!.root, rel)
  const set = watchSetFor(tree, s.editors, diskHashOf)
  const json = JSON.stringify(set)
  if (json === lastSent) return
  lastSent = json
  window.termia.files.watch(set)
}

function resendWatch(): void {
  lastSent = ''
  lastTree = null
  sync()
}

// Mantiene el árbol a la vista cargado y vigilado, y los archivos de los
// editores vigilados aunque el panel esté cerrado, con el hash que conoce cada
// editor (si cambia, se reenvía). Un cambio en una carpeta a la vista la
// vuelve a listar entera. Es el único que llama a files.watch: cada envío
// reemplaza el conjunto entero.
export function startExplorerSync(): void {
  if (started) return
  started = true
  appStore.subscribe(sync)
  subscribeTrees(sync)
  subscribeEditors(sync)
  window.termia.files.onChange((e) => {
    if (e.kind === 'dir' && shown.has(key(e.root, e.rel))) void loadDir(e.root, e.rel)
  })
  sync()
}
