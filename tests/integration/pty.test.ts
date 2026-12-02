import { execFileSync } from 'node:child_process'
import * as pty from 'node-pty'
import { describe, expect, it } from 'vitest'
import { PtyManager } from '../../src/main/pty/PtyManager'
import { buildShellEnv } from '../../src/main/pty/shellEnv'
import type { PtyDataEvent } from '../../src/shared/types'
import { INTEGRATION_DIR, makeFixtureHome } from './helpers'

function setup() {
  const home = makeFixtureHome()
  let out = ''
  let received = 0
  const manager = new PtyManager({
    spawn: (file, args, opts) => pty.spawn(file, args, opts),
    send: (channel, payload) => {
      if (channel === 'pty:data') {
        const data = (payload as PtyDataEvent).data
        out += data
        received += data.length
      }
    },
    envFor: (_cwd, nonce) =>
      buildShellEnv({
        nonce,
        baseEnv: { HOME: home, USER: process.env.USER, PATH: '/usr/bin:/bin:/usr/sbin:/sbin' },
        shell: '/bin/zsh',
        integrationDir: INTEGRATION_DIR,
        systemLocale: 'es-CL',
        home
      }),
    resolveCwd: () => home
  })
  return { manager, output: () => out, received: () => received }
}

async function waitFor(check: () => boolean, ms: number): Promise<void> {
  const start = Date.now()
  while (!check()) {
    if (Date.now() - start > ms) throw new Error('tiempo agotado')
    await new Promise((r) => setTimeout(r, 20))
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

// Pseudoterminales que este proceso tiene abiertas (los dos lados de cada par).
function openPtys(): number {
  const out = execFileSync('/usr/sbin/lsof', ['-n', '-p', String(process.pid)]).toString()
  return out.split('\n').filter((line) => /\/dev\/(ptmx|ttys)/.test(line)).length
}

describe('node-pty', () => {
  // La 1.1.0 dejaba abierta, por cada consola, la pseudoterminal de relleno que
  // abre antes de lanzar la shell. Con unas 500 se agota el cupo del sistema
  // (kern.tty.ptmx_max = 511) y ninguna consola nueva arranca: "posix_spawnp failed."
  it('abrir y cerrar consolas no deja pseudoterminales abiertas', async () => {
    const before = openPtys()
    const total = 10
    let exited = 0
    for (let i = 0; i < total; i++) {
      const p = pty.spawn('/bin/sh', ['-c', 'exit 0'], { cols: 80, rows: 24, cwd: '/', env: { PATH: '/usr/bin:/bin' } })
      p.onExit(() => {
        exited += 1
      })
    }
    await waitFor(() => exited === total, 5000)
    // node-pty cierra su lado de cada par justo después de avisar la salida.
    await waitFor(() => openPtys() <= before, 3000).catch(() => undefined)
    expect(openPtys() - before).toBe(0)
  })
})

describe('PtyManager con un PTY real', () => {
  it('una consola real ejecuta echo', async () => {
    const s = setup()
    const { id } = s.manager.spawn({ cols: 100, rows: 30 })
    await waitFor(() => s.output().includes('\x1b]133;A'), 5000)
    s.manager.write(id, 'echo hola-$((40+2))\r')
    await waitFor(() => s.output().includes('hola-42'), 5000)
    s.manager.disposeAll()
  })

  it('sin confirmaciones deja de mandar datos, y al confirmar sigue', async () => {
    const s = setup()
    const { id } = s.manager.spawn({ cols: 100, rows: 30 })
    await waitFor(() => s.output().includes('\x1b]133;A'), 5000)
    s.manager.write(id, 'yes\r')
    await sleep(800)
    const atPause = s.received()
    await sleep(400)
    // Pausado: lo que llega después es a lo sumo lo que ya estaba en camino.
    expect(s.received() - atPause).toBeLessThan(70_000)
    s.manager.ack(id, s.received())
    await sleep(300)
    expect(s.received()).toBeGreaterThan(atPause)
    s.manager.disposeAll()
  })

  it('con confirmaciones, Ctrl-C corta yes en menos de 2 s', async () => {
    const s = setup()
    const { id } = s.manager.spawn({ cols: 100, rows: 30 })
    await waitFor(() => s.output().includes('\x1b]133;A'), 5000)
    const acker = setInterval(() => s.manager.ack(id, 1_000_000), 10)
    s.manager.write(id, 'yes\r')
    await sleep(500)
    s.manager.write(id, '\x03')
    s.manager.write(id, 'echo fin-$((1+1))\r')
    await waitFor(() => s.output().includes('fin-2'), 2000)
    clearInterval(acker)
    s.manager.disposeAll()
  })
})
