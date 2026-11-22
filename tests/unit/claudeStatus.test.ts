import { describe, expect, it } from 'vitest'
import { parseProgramStatus, PROBE_REPLY } from '../../src/renderer/src/terminal/claudeStatus'

const b64 = (s: string): string => Buffer.from(s, 'utf8').toString('base64')

describe('parseProgramStatus (OSC 7501 de Claude Code)', () => {
  it('lee un pedido de permiso con su detalle y su id', () => {
    expect(parseProgramStatus(`state=blocked:app=claude-code:id=a1:kind=permission:msg=${b64('Bash(npm test)')}`)).toEqual({
      state: 'blocked',
      kind: 'permission',
      msg: 'Bash(npm test)',
      id: 'a1'
    })
  })
  it('lee el título de la sesión', () => {
    expect(parseProgramStatus(`state=done:app=claude-code:title=${b64('Secretos desde el Llavero')}`)).toEqual({
      state: 'done',
      title: 'Secretos desde el Llavero'
    })
  })
  it('ignora el progreso', () => {
    expect(parseProgramStatus('state=working:app=claude-code:progress=40')).toEqual({ state: 'working' })
  })
  it('clear puede venir sin app y con o sin id', () => {
    expect(parseProgramStatus('state=clear')).toEqual({ state: 'clear' })
    expect(parseProgramStatus('state=clear:id=a1')).toEqual({ state: 'clear', id: 'a1' })
  })
  it('lee idle y error, con texto en UTF-8', () => {
    expect(parseProgramStatus('state=idle:app=claude-code')).toEqual({ state: 'idle' })
    expect(parseProgramStatus(`state=error:app=claude-code:msg=${b64('ñandú ✓')}`)).toEqual({ state: 'error', msg: 'ñandú ✓' })
  })
  it('rechaza lo que no es un estado de Claude Code', () => {
    expect(parseProgramStatus('?')).toBeNull()
    expect(parseProgramStatus('state=working:app=otro')).toBeNull()
    expect(parseProgramStatus('state=working')).toBeNull()
    expect(parseProgramStatus('state=volando:app=claude-code')).toBeNull()
    expect(parseProgramStatus('state=blocked:app=claude-code:kind=raro')).toBeNull()
    expect(parseProgramStatus('state=done:app=claude-code:msg=%%%')).toBeNull()
  })
  it('si una clave se repite, gana la primera', () => {
    expect(parseProgramStatus('state=done:app=claude-code:state=working')).toEqual({ state: 'done' })
  })
  it('descarta un id con caracteres raros', () => {
    expect(parseProgramStatus('state=idle:app=claude-code:id=a b')).toEqual({ state: 'idle' })
  })
  it('quita los caracteres de control y corta los textos largos', () => {
    expect(parseProgramStatus(`state=done:app=claude-code:msg=${b64('a\x1b[2Jb\x07c')}`)).toEqual({ state: 'done', msg: 'a[2Jbc' })
    // Claude corta el título a 192 bytes y el detalle a 2048.
    const largo = parseProgramStatus(`state=done:app=claude-code:title=${b64('x'.repeat(190))}:msg=${b64('y'.repeat(2000))}`)
    expect((largo as { title: string }).title).toHaveLength(120)
    expect((largo as { msg: string }).msg).toHaveLength(300)
  })
  it('descarta, sin decodificar, textos más grandes de lo que Claude manda', () => {
    const start = Date.now()
    expect(parseProgramStatus(`state=done:app=claude-code:msg=${'A'.repeat(7_500_000)}`)).toBeNull()
    expect(parseProgramStatus(`state=done:app=claude-code:title=${b64('t'.repeat(400))}`)).toBeNull()
    expect(Date.now() - start).toBeLessThan(200)
  })
  it('cambia los saltos de línea del detalle por un espacio', () => {
    expect(parseProgramStatus(`state=blocked:app=claude-code:msg=${b64('línea uno\nlínea dos')}`)).toEqual({
      state: 'blocked',
      msg: 'línea uno línea dos'
    })
    expect(parseProgramStatus(`state=blocked:app=claude-code:msg=${b64('uno\r\ndos\ntres')}`)).toEqual({
      state: 'blocked',
      msg: 'uno dos tres'
    })
  })
  it('quita los caracteres de formato y de dirección del texto', () => {
    const sucio = 'a\u200bb\u200ec\u200fd\u202ae\u202ef\u2066g\u2069h\ufeffi'
    expect(parseProgramStatus(`state=done:app=claude-code:title=${b64(sucio)}:msg=${b64(sucio)}`)).toEqual({
      state: 'done',
      title: 'abcdefghi',
      msg: 'abcdefghi'
    })
  })
  it('un título de solo espacios (o de solo caracteres invisibles) no cuenta como título', () => {
    expect(parseProgramStatus(`state=working:app=claude-code:title=${b64('   ')}`)).toEqual({ state: 'working' })
    expect(parseProgramStatus(`state=working:app=claude-code:title=${b64(' \u200b ')}`)).toEqual({ state: 'working' })
    expect(parseProgramStatus(`state=working:app=claude-code:title=${b64('  Hola  ')}`)).toEqual({
      state: 'working',
      title: 'Hola'
    })
  })
  it('clear de otra aplicación se rechaza (decisión 6 del diseño)', () => {
    expect(parseProgramStatus('state=clear:app=otra-cosa')).toBeNull()
    expect(parseProgramStatus('state=clear:app=otra-cosa:id=a1')).toBeNull()
    expect(parseProgramStatus('state=clear:app=claude-code:id=a1')).toEqual({ state: 'clear', id: 'a1' })
  })
  it('la respuesta a la pregunta es fija', () => {
    expect(PROBE_REPLY).toBe('\x1b]7501;?\x07')
  })
})
