import { basename } from 'node:path'
import { isContainerName, type DockerContainer, type PortAction, type PortGroup } from '../../shared/ports'

export interface ProcInfo {
  ppid: number
  tty: string
  comm: string
}

const MAX_RANGE = 1000
const SYSTEM_DIRS = ['/System/', '/usr/libexec/', '/usr/sbin/', '/sbin/']
const NO_TTY = new Set(['??', '-', ''])
const DOCKER = /com\.docker|vpnkit|docker-proxy|orbstack/i
// Procesos de macOS cuyo nombre no dice qué son.
const SYSTEM_NAMES: Record<string, string> = {
  ControlCenter: 'Receptor AirPlay',
  rapportd: 'Continuidad'
}

// Lee `ps -axo pid=,ppid=,tty=,comm=`. `comm` va al final porque puede tener espacios.
export function parsePsProcs(stdout: string): Map<number, ProcInfo> {
  const out = new Map<number, ProcInfo>()
  for (const line of stdout.split('\n')) {
    const m = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.+?)\s*$/.exec(line)
    if (m) out.set(Number(m[1]), { ppid: Number(m[2]), tty: m[3]!, comm: m[4]! })
  }
  return out
}

// `docker ps` junta con comas el nombre del contenedor y sus alias de `--link`
// (`web/db`): solo el nombre propio, sin «/», sirve para `docker stop`. Si no hay
// uno válido, el puerto queda sin acción.
function ownName(names: string | undefined): string | null {
  return (names ?? '').split(',').find((n) => isContainerName(n)) ?? null
}

// Lee `docker ps --format '{{.Names}}\t{{.Image}}\t{{.Ports}}'`: puerto TCP del
// host → contenedor. Los puertos sin publicar (`3306/tcp`) y los UDP no cuentan.
export function parseDockerPs(stdout: string): Map<number, DockerContainer> {
  const out = new Map<number, DockerContainer>()
  for (const line of stdout.split('\n')) {
    const [names, image, ports] = line.split('\t')
    const name = ownName(names)
    if (!name || image === undefined || !ports) continue
    for (const mapping of ports.split(',')) {
      const m = /:(\d{1,5})(?:-(\d{1,5}))?->[\d-]+\/tcp\s*$/.exec(mapping.trim())
      if (!m) continue
      const start = Number(m[1])
      const end = m[2] ? Number(m[2]) : start
      if (end < start || end - start >= MAX_RANGE) continue
      for (let p = start; p <= end; p++) {
        if (p >= 1 && p <= 65535 && !out.has(p)) out.set(p, { name, image })
      }
    }
  }
  return out
}

export function isDockerBackend(process: string, comm: string): boolean {
  return DOCKER.test(process) || DOCKER.test(comm)
}

// El nombre del primer `X.app` de la ruta del ejecutable.
export function appName(comm: string): string | null {
  const m = /\/([^/]+)\.app\//.exec(comm)
  return m ? m[1]! : null
}

function isClaudeCode(comm: string): boolean {
  return basename(comm) === 'claude' || comm.includes('/claude/versions/')
}

export interface ClassifyInput {
  process: string
  consoleId: string | null
  proc: ProcInfo | undefined
  container: DockerContainer | undefined
  dockerBackend: boolean
}

export interface Classified {
  group: PortGroup
  label: string
  action: PortAction
  container: DockerContainer | null
}

// En orden: el primer caso que aplica gana. El backend de Docker va primero y
// nunca se termina, ni aunque cuelgue de una consola: escucha por todos los contenedores.
export function classifyPort(i: ClassifyInput): Classified {
  const comm = i.proc?.comm ?? ''
  if (i.dockerBackend) {
    return i.container
      ? { group: 'tuyo', label: i.container.name, action: 'detener', container: i.container }
      : { group: 'app', label: 'Docker', action: null, container: null }
  }
  if (i.consoleId) return { group: 'tuyo', label: i.process, action: 'terminar', container: null }
  // Sin datos de ps no se sabe si es de macOS: se muestra, pero no se ofrece terminarlo.
  if (!i.proc) return { group: 'app', label: i.process, action: null, container: null }
  if (isClaudeCode(comm)) return { group: 'app', label: 'Claude Code', action: 'terminar', container: null }
  if (!NO_TTY.has(i.proc.tty)) return { group: 'tuyo', label: i.process, action: 'terminar', container: null }
  if (SYSTEM_DIRS.some((dir) => comm.startsWith(dir))) {
    const label = SYSTEM_NAMES[i.process] ?? appName(comm) ?? i.process
    return { group: 'sistema', label, action: null, container: null }
  }
  return { group: 'app', label: appName(comm) ?? i.process, action: 'terminar', container: null }
}
