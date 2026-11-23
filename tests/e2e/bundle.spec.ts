import { test, expect } from '@playwright/test'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

// Revisa la interfaz compilada (npm run build), sin abrir la app.
const RENDERER = resolve(__dirname, '../../out/renderer')

// El editor (CodeMirror) se carga recién al abrir el primer archivo: la
// interfaz arranca sin él y el editor va en un archivo aparte.
test('el editor va en un archivo aparte y la interfaz arranca sin él', () => {
  const html = readFileSync(join(RENDERER, 'index.html'), 'utf8')
  const entry = /<script type="module"[^>]*src="\.\/([^"]+)"/.exec(html)?.[1]
  expect(entry).toBeTruthy()
  const entryPath = join(RENDERER, entry!)
  const code = readFileSync(entryPath, 'utf8')
  // `cm-content` es una clase que solo nombra el código de CodeMirror.
  expect(code).not.toContain('cm-content')
  expect(statSync(entryPath).size).toBeLessThan(1.6 * 1024 * 1024)
  const assets = join(RENDERER, 'assets')
  const editor = readdirSync(assets).filter((f) => f.endsWith('.js') && readFileSync(join(assets, f), 'utf8').includes('cm-content'))
  expect(editor).toHaveLength(1)
})
