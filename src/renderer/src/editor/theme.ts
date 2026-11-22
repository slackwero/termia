import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { EditorState, type Extension } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { tags as t } from '@lezer/highlight'

// Los colores del editor salen de la paleta de TermIA: los mismos de la consola
// (styles.css y el tema de xterm.js en TerminalView).
const C = {
  text: '#E6E8EB',
  text2: '#A3ACB7',
  muted: '#8A939E',
  dim: '#5B636E',
  accent: '#4FD1C5',
  blue: '#79B8FF',
  lightBlue: '#A5CDFF',
  magenta: '#C792EA',
  green: '#8BD17C',
  yellow: '#F2B366',
  red: '#F5876B',
  selection: '#3A4A5C'
}

const chrome = EditorView.theme(
  {
    '&': {
      height: '100%',
      backgroundColor: 'var(--bg)',
      color: C.text,
      fontSize: '13px'
    },
    '&.cm-focused': { outline: 'none' },
    '.cm-scroller': {
      fontFamily: 'var(--font-mono)',
      lineHeight: '1.5'
    },
    '.cm-content': { caretColor: C.accent, padding: '8px 0' },
    '.cm-cursor, .cm-dropCursor': { borderLeftColor: C.accent, borderLeftWidth: '2px' },
    '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': {
      backgroundColor: C.selection
    },
    '.cm-activeLine': { backgroundColor: 'rgba(255, 255, 255, 0.035)' },
    '.cm-gutters': {
      backgroundColor: 'var(--bg)',
      color: C.dim,
      border: 'none',
      paddingLeft: '8px'
    },
    '.cm-activeLineGutter': { backgroundColor: 'transparent', color: C.text2 },
    '.cm-lineNumbers .cm-gutterElement': { padding: '0 12px 0 4px' },
    '&.cm-focused .cm-matchingBracket': {
      backgroundColor: 'rgba(79, 209, 197, 0.16)',
      outline: '1px solid rgba(79, 209, 197, 0.5)'
    },
    '&.cm-focused .cm-nonmatchingBracket': { color: C.red, outline: `1px solid ${C.red}` },
    '.cm-searchMatch': { backgroundColor: 'rgba(242, 179, 102, 0.22)', outline: '1px solid rgba(242, 179, 102, 0.45)' },
    '.cm-searchMatch.cm-searchMatch-selected': { backgroundColor: 'rgba(242, 179, 102, 0.45)' },
    '.cm-selectionMatch': { backgroundColor: 'rgba(121, 184, 255, 0.14)' },
    '.cm-panels': {
      backgroundColor: 'var(--bg-raised)',
      color: C.text,
      fontFamily: 'var(--font-ui)',
      fontSize: '12px'
    },
    '.cm-panels.cm-panels-top': { borderBottom: '1px solid var(--border)' },
    '.cm-panels.cm-panels-bottom': { borderTop: '1px solid var(--border)' },
    '.cm-panel input[type=text], .cm-panel .cm-textfield': {
      backgroundColor: 'var(--bg)',
      color: C.text,
      border: '1px solid var(--border-strong)',
      borderRadius: '4px',
      fontFamily: 'var(--font-mono)',
      fontSize: '12px',
      padding: '3px 6px'
    },
    '.cm-panel input[type=text]:focus, .cm-panel .cm-textfield:focus': { outline: 'none', borderColor: C.accent },
    '.cm-panel .cm-button': {
      backgroundImage: 'none',
      backgroundColor: 'var(--bg-hover)',
      color: C.text,
      border: '1px solid var(--border-strong)',
      borderRadius: '4px',
      fontFamily: 'var(--font-ui)',
      fontSize: '12px'
    },
    '.cm-panel .cm-button:hover': { backgroundColor: 'var(--border)' },
    '.cm-panel label': { color: C.text2 },
    '.cm-panel.cm-search [name=close]': { color: C.muted, fontSize: '16px' },
    '.cm-tooltip': { backgroundColor: 'var(--bg-raised)', color: C.text, border: '1px solid var(--border-strong)' }
  },
  { dark: true }
)

const highlight = HighlightStyle.define([
  { tag: [t.keyword, t.controlKeyword, t.moduleKeyword, t.operatorKeyword, t.modifier, t.definitionKeyword], color: C.magenta },
  { tag: [t.string, t.special(t.string), t.character, t.regexp], color: C.green },
  { tag: [t.number, t.bool, t.null, t.atom, t.unit], color: C.yellow },
  { tag: [t.comment, t.lineComment, t.blockComment, t.docComment], color: C.muted, fontStyle: 'italic' },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.function(t.definition(t.variableName))], color: C.blue },
  { tag: [t.typeName, t.className, t.namespace, t.standard(t.typeName)], color: C.accent },
  { tag: [t.propertyName, t.attributeName], color: C.lightBlue },
  { tag: [t.definition(t.variableName), t.definition(t.propertyName)], color: C.text },
  { tag: [t.variableName, t.self, t.labelName], color: C.text },
  { tag: [t.operator, t.punctuation, t.bracket, t.separator], color: C.text2 },
  { tag: [t.tagName, t.angleBracket], color: C.red },
  { tag: [t.meta, t.processingInstruction, t.annotation], color: C.muted },
  { tag: [t.escape, t.special(t.variableName)], color: C.yellow },
  { tag: t.heading, color: C.blue, fontWeight: 'bold' },
  { tag: t.strong, fontWeight: 'bold' },
  { tag: t.emphasis, fontStyle: 'italic' },
  { tag: t.strikethrough, textDecoration: 'line-through' },
  { tag: [t.link, t.url], color: C.accent, textDecoration: 'underline' },
  { tag: t.quote, color: C.text2, fontStyle: 'italic' },
  { tag: [t.monospace], color: C.green },
  { tag: t.invalid, color: C.red }
])

// Los textos que CodeMirror muestra (buscar, reemplazar, ir a una línea…), en español.
const phrases = EditorState.phrases.of({
  Find: 'Buscar',
  Replace: 'Reemplazar',
  next: 'siguiente',
  previous: 'anterior',
  all: 'todas',
  'match case': 'distinguir mayúsculas',
  regexp: 'expresión regular',
  'by word': 'palabra completa',
  replace: 'reemplazar',
  'replace all': 'reemplazar todas',
  close: 'cerrar',
  'Go to line': 'Ir a la línea',
  go: 'ir',
  'current match': 'coincidencia actual',
  'on line': 'en la línea',
  'replaced match on line $': 'se reemplazó la coincidencia de la línea $',
  'replaced $ matches': 'se reemplazaron $ coincidencias',
  'Selection deleted': 'Selección borrada',
  'Control character': 'Carácter de control'
})

export const termiaTheme: Extension = [chrome, syntaxHighlighting(highlight), phrases]
