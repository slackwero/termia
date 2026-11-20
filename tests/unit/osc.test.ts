import { describe, expect, it } from 'vitest'
import { decodeOsc7, parseOsc633 } from '../../src/shared/osc'

describe('decodeOsc7', () => {
  it('decodifica la ruta de una URL file://', () => {
    expect(decodeOsc7('file://mac/Users/ana/Mis%20cosas')).toBe('/Users/ana/Mis cosas')
  })
  it('decodifica UTF-8', () => {
    expect(decodeOsc7('file://mac/tmp/a%C3%B1o')).toBe('/tmp/año')
  })
  it('acepta un host vacío', () => {
    expect(decodeOsc7('file:///tmp')).toBe('/tmp')
  })
  it('rechaza otros esquemas', () => {
    expect(decodeOsc7('http://mac/tmp')).toBeNull()
  })
  it('rechaza UTF-8 inválido', () => {
    expect(decodeOsc7('file://mac/tmp/%E0%A4')).toBeNull()
  })
  it('rechaza caracteres de control', () => {
    expect(decodeOsc7('file://mac/tmp/a%0Ab')).toBeNull()
  })
  it('rechaza una URL sin ruta', () => {
    expect(decodeOsc7('file://mac')).toBeNull()
  })
})

describe('parseOsc633', () => {
  it('lee la línea de comando', () => {
    expect(parseOsc633('E;git status')).toEqual({ kind: 'E', commandLine: 'git status' })
  })
  it('decodifica ; escapado', () => {
    expect(parseOsc633('E;echo a\\x3bb')).toEqual({ kind: 'E', commandLine: 'echo a;b' })
  })
  it('decodifica la barra invertida escapada', () => {
    expect(parseOsc633('E;echo a\\\\b')).toEqual({ kind: 'E', commandLine: 'echo a\\b' })
  })
  it('decodifica caracteres de control escapados', () => {
    expect(parseOsc633('E;l\\x0al')).toEqual({ kind: 'E', commandLine: 'l\nl' })
  })
  it('ignora los otros tipos', () => {
    expect(parseOsc633('A')).toBeNull()
  })
})
