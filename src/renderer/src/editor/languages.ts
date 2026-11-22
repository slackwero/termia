import { css } from '@codemirror/lang-css'
import { html } from '@codemirror/lang-html'
import { javascriptLanguage, jsxLanguage, tsxLanguage, typescriptLanguage } from '@codemirror/lang-javascript'
import { json } from '@codemirror/lang-json'
import { markdown } from '@codemirror/lang-markdown'
import { python } from '@codemirror/lang-python'
import { yaml } from '@codemirror/lang-yaml'
import { StreamLanguage } from '@codemirror/language'
import { shell } from '@codemirror/legacy-modes/mode/shell'
import type { Extension } from '@codemirror/state'

export type LanguageName =
  | 'typescript'
  | 'tsx'
  | 'javascript'
  | 'jsx'
  | 'json'
  | 'markdown'
  | 'css'
  | 'html'
  | 'python'
  | 'yaml'
  | 'shell'
  | 'text'

const BY_EXTENSION: Readonly<Record<string, LanguageName>> = {
  ts: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  tsx: 'tsx',
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  jsx: 'jsx',
  json: 'json',
  jsonc: 'json',
  md: 'markdown',
  markdown: 'markdown',
  css: 'css',
  html: 'html',
  htm: 'html',
  py: 'python',
  pyi: 'python',
  yml: 'yaml',
  yaml: 'yaml',
  sh: 'shell',
  bash: 'shell',
  zsh: 'shell'
}

// Archivos de shell que se reconocen por su nombre completo, no por la extensión.
const SHELL_NAMES = new Set(['.zshrc', '.zshenv', '.zprofile', '.bashrc', '.bash_profile', '.profile', 'Dockerfile'])

// Qué colores de sintaxis lleva un archivo, por su nombre. Solo mira el nombre,
// no la carpeta. Lo que no se reconoce es texto plano.
export function languageFor(fileName: string): LanguageName {
  const name = fileName.slice(fileName.lastIndexOf('/') + 1)
  if (SHELL_NAMES.has(name)) return 'shell'
  const dot = name.lastIndexOf('.')
  // Sin punto, o solo el del principio (un archivo oculto como .gitignore): sin extensión.
  if (dot <= 0) return 'text'
  return BY_EXTENSION[name.slice(dot + 1).toLowerCase()] ?? 'text'
}

// La extensión de CodeMirror que colorea ese lenguaje. Solo colores: nada de
// autocompletar ni de cerrar etiquetas solo.
export function languageExtension(language: LanguageName): Extension {
  switch (language) {
    // Los lenguajes de JavaScript van sin su soporte, que suma autocompletar
    // y, con JSX, cerrar etiquetas.
    case 'typescript':
      return typescriptLanguage
    case 'tsx':
      return tsxLanguage
    case 'javascript':
      return javascriptLanguage
    case 'jsx':
      return jsxLanguage
    case 'json':
      return json()
    case 'markdown':
      // Sin seguir listas al dar Enter ni convertir en enlace lo que se pega.
      return markdown({ addKeymap: false, pasteURLAsLink: false, completeHTMLTags: false })
    case 'css':
      return css()
    case 'html':
      return html({ autoCloseTags: false })
    case 'python':
      return python()
    case 'yaml':
      return yaml()
    case 'shell':
      return StreamLanguage.define(shell)
    case 'text':
      return []
  }
}
