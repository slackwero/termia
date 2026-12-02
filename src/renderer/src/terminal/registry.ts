import type { Terminal } from '@xterm/xterm'
import type { ConsoleId } from '../../../shared/types'

// Reparte la salida de los PTY a la terminal de cada consola. La salida que
// llega antes de que la terminal esté montada (el primer prompt, por ejemplo)
// se guarda hasta que se monte.

type Writer = (data: string) => void

const writers = new Map<ConsoleId, Writer>()
const pending = new Map<ConsoleId, string[]>()
const terminals = new Map<ConsoleId, Terminal>()
// Un aviso que la terminal escribe al montarse, antes que la salida de la shell
// (por ejemplo, que la carpeta de una consola reabierta ya no existe).
const intros = new Map<ConsoleId, string>()
let routing = false

export function setIntro(id: ConsoleId, text: string): void {
  intros.set(id, text)
}

export function startPtyRouting(onExit: (id: ConsoleId, exitCode: number) => void): void {
  if (routing) return
  routing = true
  window.termia.pty.onData(({ id, data }) => {
    const writer = writers.get(id)
    if (writer) {
      writer(data)
      return
    }
    const list = pending.get(id) ?? []
    list.push(data)
    pending.set(id, list)
  })
  window.termia.pty.onExit(({ id, exitCode }) => {
    pending.delete(id)
    intros.delete(id)
    onExit(id, exitCode)
  })
}

export function attachTerminal(id: ConsoleId, term: Terminal, writer: Writer): () => void {
  terminals.set(id, term)
  writers.set(id, writer)
  // Directo a la terminal, no por el writer: no es salida del PTY y no debe
  // contar para el control de flujo.
  const intro = intros.get(id)
  if (intro !== undefined) {
    intros.delete(id)
    term.write(intro)
  }
  const queued = pending.get(id)
  if (queued) {
    pending.delete(id)
    for (const data of queued) writer(data)
  }
  return () => {
    if (writers.get(id) === writer) writers.delete(id)
    if (terminals.get(id) === term) terminals.delete(id)
  }
}

export function getTerminal(id: ConsoleId | null): Terminal | undefined {
  return id ? terminals.get(id) : undefined
}
