import type { DirEntry } from '../../../../shared/files'

export type IconKind = 'folder' | 'folder-open' | 'ts' | 'js' | 'json' | 'markdown' | 'link' | 'file'

const TS = /\.(ts|tsx|mts|cts)$/i
const JS = /\.(js|jsx|mjs|cjs)$/i
const JSON_FILE = /\.(json|jsonc)$/i
const MARKDOWN = /\.(md|markdown|mdx)$/i

// Qué ícono lleva una fila del explorador o una pestaña de editor.
export function iconKindFor(name: string, kind: DirEntry['kind'] = 'file', open = false): IconKind {
  if (kind === 'dir') return open ? 'folder-open' : 'folder'
  if (kind === 'link-outside' || kind === 'link-broken') return 'link'
  if (TS.test(name)) return 'ts'
  if (JS.test(name)) return 'js'
  if (JSON_FILE.test(name)) return 'json'
  if (MARKDOWN.test(name)) return 'markdown'
  return 'file'
}

// Los de lenguaje son letras, como en los editores conocidos; el resto, trazos.
const GLYPHS: Partial<Record<IconKind, string>> = { ts: 'TS', js: 'JS', json: '{ }', markdown: 'M↓' }

function Stroke({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      {children}
    </svg>
  )
}

export function FileIcon({ name, kind, open }: { name: string; kind?: DirEntry['kind']; open?: boolean }): React.JSX.Element {
  const icon = iconKindFor(name, kind, open)
  const glyph = GLYPHS[icon]
  return (
    <span className={`ficon ficon--${icon}`} data-icon={icon} aria-hidden="true">
      {glyph ?? (
        <Stroke>
          {icon === 'folder' && <path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h4.6l2 2.2h8.4A1.5 1.5 0 0 1 21 8.7v9.8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z" />}
          {icon === 'folder-open' && (
            <>
              <path d="M3 18.5V6.5A1.5 1.5 0 0 1 4.5 5h4.6l2 2.2h7.4A1.5 1.5 0 0 1 20 8.7V10" />
              <path d="M3 18.5 5.6 11a1.5 1.5 0 0 1 1.4-1h13.4a1 1 0 0 1 .95 1.3L19 18.9a1.5 1.5 0 0 1-1.4 1.1H4.5A1.5 1.5 0 0 1 3 18.5z" />
            </>
          )}
          {icon === 'link' && (
            <>
              <path d="M10 14 20 4M14 4h6v6" />
              <path d="M18 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10" />
            </>
          )}
          {icon === 'file' && (
            <>
              <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
              <path d="M14 3v5h5" />
            </>
          )}
        </Stroke>
      )}
    </span>
  )
}

// El log de un job de GitLab: una consola con su prompt.
export function CiLogIcon(): React.JSX.Element {
  return (
    <span className="ficon ficon--log" data-icon="log" aria-hidden="true">
      <Stroke>
        <rect x="3" y="4" width="18" height="16" rx="2" />
        <path d="m7 9 3 3-3 3M12 15h5" />
      </Stroke>
    </span>
  )
}
