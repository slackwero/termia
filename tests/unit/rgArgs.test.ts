import { describe, expect, it } from 'vitest'
import { rgArgs } from '../../src/main/search/rgArgs'

const base = { root: '/tmp/x', query: 'hola', caseSensitive: false, regex: false }

describe('rgArgs', () => {
  it('pone el texto buscado después de -e, sin que se lea como opción', () => {
    const args = rgArgs({ ...base, query: '-rf' })
    const e = args.indexOf('-e')
    expect(args[e + 1]).toBe('-rf')
    expect(args.slice(-2)).toEqual(['--', '.'])
    expect(e).toBeLessThan(args.indexOf('--'))
  })

  it('sin regex busca el texto literal con -F', () => {
    expect(rgArgs(base)).toContain('-F')
    expect(rgArgs({ ...base, regex: true })).not.toContain('-F')
  })

  it('distingue mayúsculas solo con Aa (-s) y si no usa -i', () => {
    expect(rgArgs({ ...base, caseSensitive: true })).toContain('-s')
    expect(rgArgs({ ...base, caseSensitive: true })).not.toContain('-i')
    expect(rgArgs(base)).toContain('-i')
    expect(rgArgs(base)).not.toContain('-s')
  })

  it('pide JSON, incluye ocultos, excluye .git y limita el tamaño', () => {
    const args = rgArgs(base)
    expect(args).toEqual(expect.arrayContaining(['--json', '--hidden', '-g', '!.git', '--max-filesize', '2M']))
  })

  it('no lee la configuración de ripgrep del usuario (RIPGREP_CONFIG_PATH): un --follow ahí sacaría la búsqueda de la raíz', () => {
    const args = rgArgs(base)
    expect(args).toContain('--no-config')
    expect(args.indexOf('--no-config')).toBeLessThan(args.indexOf('--'))
  })
})
