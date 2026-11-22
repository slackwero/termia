import type { ListeningPort, PortGroup, RouterResult, RouterRule } from '../../../../shared/ports'
import { relativeTime } from '../../../../shared/time'

export type ListenStatus = 'escucha' | 'solo-local' | 'nada'

export function groupPorts(ports: ListeningPort[]): Record<PortGroup, ListeningPort[]> {
  const out: Record<PortGroup, ListeningPort[]> = { tuyo: [], app: [], sistema: [] }
  for (const p of ports) out[p.group].push(p)
  return out
}

// "adb · Warp · Claude Code ×4": los nombres de una sección plegada.
export function summary(ports: ListeningPort[]): string {
  const counts = new Map<string, number>()
  for (const p of ports) counts.set(p.label, (counts.get(p.label) ?? 0) + 1)
  return [...counts].map(([label, n]) => (n > 1 ? `${label} ×${n}` : label)).join(' · ')
}

function onPort(port: number, ports: ListeningPort[]): ListeningPort[] {
  return ports.filter((p) => p.port === port)
}

// Para una regla hacia esta Mac: si algo escucha en su puerto interno y si el
// router le puede llegar. null si apunta a otro equipo o a un rango.
export function listenStatus(rule: RouterRule, ports: ListeningPort[]): ListenStatus | null {
  if (!rule.toThisMac || rule.internalPort === null) return null
  const here = onPort(rule.internalPort, ports)
  if (here.length === 0) return 'nada'
  return here.every((p) => p.exposure === 'local') ? 'solo-local' : 'escucha'
}

// Segunda frase de la confirmación de "Abrir un puerto".
export function openWarning(port: number, ports: ListeningPort[]): string {
  const here = onPort(port, ports)
  if (here.length === 0) return `Ahora nada escucha en el puerto ${port}: desde afuera no va a responder.`
  const label = here[0]!.label
  if (here.every((p) => p.exposure === 'local')) {
    return `${label} escucha solo en esta Mac: el router no le va a llegar sin un relé.`
  }
  return `Ahí escucha ${label}.`
}

export function firstUrl(output: string): string | null {
  const m = /https?:\/\/\S+/.exec(output)
  return m ? m[0] : null
}

// «Reglas leídas hace…»: solo si hay reglas leídas de verdad. Una lectura que
// falló no tiene reglas y no debe parecer reciente y buena.
export function readStamp(result: RouterResult | null, reading: boolean, now: number): string | null {
  if (!result || reading || result.rules === null || result.readAt === null) return null
  return `Reglas leídas ${relativeTime(result.readAt, now)}`
}
