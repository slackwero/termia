import { describe, expect, it } from 'vitest'
import { killAllRunning, runCommand } from '../../src/main/exec/run'

describe('runCommand', () => {
  it('captura la salida y el código', async () => {
    const r = await runCommand('/bin/echo', ['hola'], { timeoutMs: 2000 })
    expect(r.code).toBe(0)
    expect(r.stdout).toBe('hola\n')
  })
  it('pasa la entrada estándar', async () => {
    const r = await runCommand('/bin/cat', [], { timeoutMs: 2000, input: 'dato' })
    expect(r.stdout).toBe('dato')
  })
  it('vence por tiempo', async () => {
    const t = Date.now()
    const r = await runCommand('/bin/sleep', ['10'], { timeoutMs: 200 })
    expect(r.timedOut).toBe(true)
    expect(Date.now() - t).toBeLessThan(1500)
  })
  it('mata también a los procesos nietos', async () => {
    const r = await runCommand('/bin/sh', ['-c', 'sleep 30 & echo $!; wait'], { timeoutMs: 300 })
    const pid = Number(r.stdout.trim())
    expect(pid).toBeGreaterThan(0)
    await new Promise((res) => setTimeout(res, 100))
    expect(() => process.kill(pid, 0)).toThrow()
  })
  it('corta la salida al tope', async () => {
    const r = await runCommand('/bin/echo', ['0123456789abcdef'], { timeoutMs: 2000, maxOutput: 10 })
    expect(r.stdout).toBe('0123456789')
  })
  it('cancela con la señal', async () => {
    const ac = new AbortController()
    const p = runCommand('/bin/sleep', ['10'], { timeoutMs: 5000, signal: ac.signal })
    setTimeout(() => ac.abort(), 100)
    expect((await p).canceled).toBe(true)
  })
  it('un ejecutable inexistente devuelve error sin lanzar', async () => {
    const r = await runCommand('/no/existe', [], { timeoutMs: 1000 })
    expect(r.error).toBeTruthy()
    expect(r.code).toBeNull()
  })
  it('no se cuelga si un descendiente sostiene la salida y no lo mata', async () => {
    const t = Date.now()
    const r = await runCommand('/bin/sh', ['-c', '(sleep 3; echo tarde) & echo $!; echo listo'], { timeoutMs: 4000 })
    expect(Date.now() - t).toBeLessThan(1500)
    expect(r.code).toBe(0)
    expect(r.timedOut).toBe(false)
    expect(r.stdout).toContain('listo')
    const pid = Number(r.stdout.split('\n')[0])
    expect(pid).toBeGreaterThan(0)
    expect(() => process.kill(pid, 0)).not.toThrow()
    process.kill(pid, 'SIGKILL')
  })
  it('rechaza un tiempo límite inválido sin lanzar el programa', async () => {
    for (const bad of [NaN, 0, -1, Infinity]) {
      const r = await runCommand('/bin/echo', ['x'], { timeoutMs: bad })
      expect(r.error).toBe('tiempo límite inválido')
      expect(r.stdout).toBe('')
    }
  })
  it('killAllRunning mata lo que sigue en curso y el resultado vuelve', async () => {
    const pending = runCommand('/bin/sh', ['-c', 'sleep 30 & echo $!; wait'], { timeoutMs: 20_000 })
    await new Promise((res) => setTimeout(res, 300))
    killAllRunning()
    const r = await pending
    const pid = Number(r.stdout.trim())
    expect(pid).toBeGreaterThan(0)
    await new Promise((res) => setTimeout(res, 100))
    expect(() => process.kill(pid, 0)).toThrow()
  })
  it('killAllRunning sin nada en curso no falla', () => {
    expect(() => killAllRunning()).not.toThrow()
  })
})
