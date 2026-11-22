import { describe, expect, it } from 'vitest'
import { languageFor } from '../../src/renderer/src/editor/languages'

describe('languageFor', () => {
  it('reconoce el lenguaje por la extensión', () => {
    expect(languageFor('a.tsx')).toBe('tsx')
    expect(languageFor('a.ts')).toBe('typescript')
    expect(languageFor('x.yml')).toBe('yaml')
    expect(languageFor('x.yaml')).toBe('yaml')
    expect(languageFor('b.jsx')).toBe('jsx')
    expect(languageFor('b.mjs')).toBe('javascript')
    expect(languageFor('package.json')).toBe('json')
    expect(languageFor('README.md')).toBe('markdown')
    expect(languageFor('estilos.css')).toBe('css')
    expect(languageFor('index.html')).toBe('html')
    expect(languageFor('main.py')).toBe('python')
    expect(languageFor('instalar.sh')).toBe('shell')
  })

  it('no distingue mayúsculas en la extensión y mira solo el nombre, no la carpeta', () => {
    expect(languageFor('NOTAS.MD')).toBe('markdown')
    expect(languageFor('src/componentes.v2/a.TSX')).toBe('tsx')
    expect(languageFor('carpeta.ts/LICENSE')).toBe('text')
  })

  it('reconoce .zshrc y Dockerfile como shell', () => {
    expect(languageFor('.zshrc')).toBe('shell')
    expect(languageFor('.bashrc')).toBe('shell')
    expect(languageFor('Dockerfile')).toBe('shell')
    expect(languageFor('docker/Dockerfile')).toBe('shell')
  })

  it('lo demás es texto plano', () => {
    expect(languageFor('LICENSE')).toBe('text')
    expect(languageFor('.gitignore')).toBe('text')
    expect(languageFor('notas.txt')).toBe('text')
    expect(languageFor('sin-extension.')).toBe('text')
  })
})
