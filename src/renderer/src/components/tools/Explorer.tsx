import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { absPath, highlightedRel, updateTree, useTree, visibleRows, withExpanded, type TreeRow } from '../../state/explorerState'
import { retryRoot } from '../../state/explorerSync'
import { RootMemory } from '../../state/rootMemory'
import { appStore, useAppState } from '../../state/store'
import { quotePath } from '../../../../shared/shellQuote'
import { clampMenuPosition } from '../routes/menuPosition'
import { FileIcon } from './fileIcons'

// Las filas tienen alto fijo y solo se dibujan las que se ven, más un margen:
// así una carpeta de miles de archivos no frena la ventana.
const ROW_HEIGHT = 22
const OVERSCAN = 12
const INDENT = 12

const LINK_TITLES: Record<string, string> = {
  'link-outside': 'Enlace que sale del proyecto: no se abre.',
  'link-broken': 'Enlace roto: no se abre.'
}

// Dónde quedó el desplazamiento de cada árbol, para verlo igual al volver.
const scrollByRoot = new RootMemory<number>()

const isDir = (r: TreeRow): boolean => r.entry.kind === 'dir'
const isLink = (r: TreeRow): boolean => r.entry.kind === 'link-outside' || r.entry.kind === 'link-broken'

function setExpanded(root: string, rel: string, on?: boolean): void {
  updateTree(root, (s) => withExpanded(s, rel, on ?? !s.expanded.has(rel)))
}

function Chevron({ open }: { open: boolean }): React.JSX.Element {
  return (
    <svg
      width="10"
      height="10"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ transform: open ? 'rotate(90deg)' : undefined }}
    >
      <path d="M9 5l7 7-7 7" />
    </svg>
  )
}

interface MenuProps {
  root: string
  row: TreeRow
  x: number
  y: number
  // `refocus`: devolver el foco al árbol (al cerrar con Escape).
  onClose: (refocus: boolean) => void
}

// Menú del clic derecho sobre una fila.
function ExplorerMenu({ root, row, x, y, onClose }: MenuProps): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState({ left: x, top: y })
  const consoleAlive = useAppState((s) => {
    const c = s.consoles.find((x) => x.id === s.activeId)
    return c !== undefined && c.phase !== 'exited'
  })

  // Se mide el menú ya dibujado y se acota para que no se salga de la ventana.
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    setPosition(
      clampMenuPosition({ x, y, width: el.offsetWidth, height: el.offsetHeight, viewportWidth: window.innerWidth, viewportHeight: window.innerHeight })
    )
    el.querySelector('button')?.focus()
  }, [x, y])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        onClose(true)
        return
      }
      // Flechas entre las opciones habilitadas, con vuelta; Inicio y Fin a los extremos.
      // Solo con el foco en el menú: una flecha en otro lado (el editor) no es suya.
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return
      if (!ref.current?.contains(document.activeElement)) return
      const items = [...(ref.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])]
      if (items.length === 0) return
      const at = items.indexOf(document.activeElement as HTMLButtonElement)
      let next: number
      if (e.key === 'Home') next = 0
      else if (e.key === 'End') next = items.length - 1
      else if (e.key === 'ArrowDown') next = at < 0 ? 0 : (at + 1) % items.length
      else next = at < 0 ? items.length - 1 : (at - 1 + items.length) % items.length
      e.preventDefault()
      items[next]?.focus()
    }
    const onDown = (e: MouseEvent): void => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose(false)
    }
    // Sin el foco de la ventana, el menú no tiene a quién atender.
    const onBlur = (): void => onClose(false)
    document.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', onDown)
    window.addEventListener('blur', onBlur)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('mousedown', onDown)
      window.removeEventListener('blur', onBlur)
    }
  }, [onClose])

  const abs = absPath(root, row.rel)
  // Una ruta con un salto de línea u otro carácter de control no se escribe: la
  // shell ejecutaría lo que viene después.
  const writable = quotePath(abs) !== null
  const writeTitle = !consoleAlive
    ? 'No hay una consola abierta.'
    : !writable
      ? 'El nombre tiene un carácter de control: no se puede escribir en la consola sin riesgo.'
      : undefined
  const run = (action: () => void) => () => {
    onClose(true)
    action()
  }

  return (
    <div
      ref={ref}
      className="route-menu explorer-menu"
      role="menu"
      aria-label={`Opciones de ${row.entry.name}`}
      style={{ left: position.left, top: position.top }}
      // Si el foco sale del menú (un atajo que activa otra pestaña, por ejemplo),
      // el menú se cierra: abierto y sin foco, se quedaría con Escape y las flechas.
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) onClose(false)
      }}
    >
      <button className="route-menu__item" role="menuitem" onClick={run(() => window.termia.app.copyText(abs))}>
        Copiar ruta
      </button>
      {row.rel !== '' && (
        <button className="route-menu__item" role="menuitem" onClick={run(() => window.termia.app.copyText(row.rel))}>
          Copiar ruta relativa
        </button>
      )}
      <button className="route-menu__item" role="menuitem" onClick={run(() => window.termia.files.reveal(root, row.rel))}>
        Mostrar en Finder
      </button>
      <button
        className="route-menu__item"
        role="menuitem"
        disabled={!consoleAlive || !writable}
        title={writeTitle}
        onClick={run(() => appStore.writePathToConsole(abs))}
      >
        Escribir la ruta en la consola
      </button>
    </div>
  )
}

// El árbol del proyecto: lo desplegado se carga y se vigila desde explorerSync.
export function Explorer({ root }: { root: string }): React.JSX.Element {
  const tree = useTree(root)
  const rows = useMemo(() => visibleRows(tree), [tree])
  // El archivo del editor activo, si es de este proyecto.
  const activeRel = useAppState((s) => {
    if (s.activeEditorId === null) return null
    const e = s.editors.find((x) => x.id === s.activeEditorId)
    return e && e.root === root ? e.rel : null
  })
  // La fila del archivo activo; si su carpeta está plegada, esa carpeta.
  const highlighted = useMemo(() => highlightedRel(tree, rows, activeRel), [tree, rows, activeRel])
  const [cursor, setCursor] = useState<string | null>(null)
  const [menu, setMenu] = useState<{ row: TreeRow; x: number; y: number } | null>(null)
  const [view, setView] = useState({ top: 0, height: 0 })
  const scrollRef = useRef<HTMLDivElement>(null)
  const idBase = useId()

  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return
    el.scrollTop = scrollByRoot.get(root) ?? 0
    const measure = (): void => setView({ top: el.scrollTop, height: el.clientHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [root])

  const first = Math.max(0, Math.floor(view.top / ROW_HEIGHT) - OVERSCAN)
  const last = Math.min(rows.length, Math.ceil((view.top + view.height) / ROW_HEIGHT) + OVERSCAN)
  const cursorIndex = cursor === null ? -1 : rows.findIndex((r) => r.rel === cursor)

  const activate = (r: TreeRow): void => {
    setCursor(r.rel)
    if (isDir(r)) setExpanded(root, r.rel)
    else if (!isLink(r)) appStore.openFile(root, r.rel)
  }

  // Mueve el cursor del teclado y lo trae a la vista.
  const move = (index: number): void => {
    const r = rows[index]
    const el = scrollRef.current
    if (!r || !el) return
    setCursor(r.rel)
    const top = index * ROW_HEIGHT
    if (top < el.scrollTop) el.scrollTop = top
    else if (top + ROW_HEIGHT > el.scrollTop + el.clientHeight) el.scrollTop = top + ROW_HEIGHT - el.clientHeight
  }

  const openMenuAt = (r: TreeRow, x: number, y: number): void => {
    setCursor(r.rel)
    setMenu({ row: r, x, y })
  }

  const onKeyDown = (e: React.KeyboardEvent): void => {
    const r = cursorIndex >= 0 ? rows[cursorIndex] : undefined
    const open = r !== undefined && tree.expanded.has(r.rel)
    switch (e.key) {
      case 'ArrowDown':
        move(cursorIndex < 0 ? 0 : Math.min(cursorIndex + 1, rows.length - 1))
        break
      case 'ArrowUp':
        move(cursorIndex < 0 ? 0 : Math.max(cursorIndex - 1, 0))
        break
      case 'Home':
        move(0)
        break
      case 'End':
        move(rows.length - 1)
        break
      case 'ArrowRight':
        // Despliega; si ya lo estaba, baja a su primer hijo.
        if (r && isDir(r)) {
          if (!open) setExpanded(root, r.rel, true)
          else if ((rows[cursorIndex + 1]?.depth ?? 0) > r.depth) move(cursorIndex + 1)
        }
        break
      case 'ArrowLeft':
        // Pliega; si ya lo estaba (o es un archivo), sube a su carpeta.
        if (r && isDir(r) && open) setExpanded(root, r.rel, false)
        else if (r) {
          for (let i = cursorIndex - 1; i >= 0; i--) {
            if ((rows[i]?.depth ?? 0) < r.depth) {
              move(i)
              break
            }
          }
        }
        break
      case 'Enter':
        if (r) activate(r)
        break
      case 'ContextMenu':
      case 'F10':
        if (e.key === 'F10' && !e.shiftKey) return
        if (r && scrollRef.current) {
          const box = scrollRef.current.getBoundingClientRect()
          openMenuAt(r, box.left + 24, box.top + (cursorIndex + 1) * ROW_HEIGHT - scrollRef.current.scrollTop)
        }
        break
      default:
        return
    }
    e.preventDefault()
  }

  const closeMenu = useCallback((refocus: boolean): void => {
    setMenu(null)
    if (refocus) scrollRef.current?.focus()
  }, [])

  return (
    <>
      <div
        ref={scrollRef}
        className="explorer"
        data-testid="explorer"
        role="tree"
        tabIndex={0}
        aria-label="Archivos del proyecto"
        aria-activedescendant={cursorIndex >= first && cursorIndex < last ? `${idBase}-${cursorIndex}` : undefined}
        onKeyDown={onKeyDown}
        onScroll={(e) => {
          const el = e.currentTarget
          scrollByRoot.set(root, el.scrollTop)
          // Un menú abierto quedaría lejos de su fila: se cierra al desplazar.
          if (menu) closeMenu(true)
          setView({ top: el.scrollTop, height: el.clientHeight })
        }}
      >
        <div className="explorer__rows" style={{ height: rows.length * ROW_HEIGHT }}>
          {rows.slice(first, last).map((r, i) => {
            const index = first + i
            const dir = isDir(r)
            const open = dir && tree.expanded.has(r.rel)
            const link = isLink(r)
            const classes = ['explorer__row']
            if (r.rel === '') classes.push('explorer__row--root')
            if (r.rel === cursor) classes.push('explorer__row--cursor')
            if (r.rel === highlighted) classes.push('explorer__row--active')
            if (r.entry.ignored) classes.push('explorer__row--ignored')
            if (link) classes.push('explorer__row--link')
            return (
              <div
                key={r.rel}
                id={`${idBase}-${index}`}
                className={classes.join(' ')}
                role="treeitem"
                aria-level={r.depth + 1}
                aria-expanded={dir ? open : undefined}
                aria-selected={r.rel === cursor}
                data-testid="explorer-row"
                data-rel={r.rel}
                data-kind={r.entry.kind}
                data-depth={r.depth}
                data-ignored={r.entry.ignored ? 'true' : 'false'}
                data-active={r.rel === highlighted ? 'true' : 'false'}
                title={link ? LINK_TITLES[r.entry.kind] : r.rel === '' ? root : r.entry.name}
                style={{ top: index * ROW_HEIGHT, paddingLeft: 6 + r.depth * INDENT }}
                onClick={() => activate(r)}
                onContextMenu={(e) => {
                  e.preventDefault()
                  openMenuAt(r, e.clientX, e.clientY)
                }}
              >
                <span className="explorer__twisty" aria-hidden="true">
                  {dir && <Chevron open={open} />}
                </span>
                <FileIcon name={r.entry.name} kind={r.entry.kind} open={open} />
                <span className="explorer__name">{r.entry.name}</span>
              </div>
            )
          })}
        </div>
        {tree.denied && (
          <div className="explorer__denied" data-testid="explorer-denied" role="status">
            <p>TermIA no puede mostrar esta carpeta: no es la de ninguna consola abierta.</p>
            <button className="button button--small" onClick={() => retryRoot(root)}>
              Reintentar
            </button>
          </div>
        )}
      </div>
      {menu && createPortal(<ExplorerMenu root={root} row={menu.row} x={menu.x} y={menu.y} onClose={closeMenu} />, document.body)}
    </>
  )
}
