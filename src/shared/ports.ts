// Puertos TCP que escuchan en esta Mac y reglas de reenvío del router.
export type Exposure = 'all' | 'local' | 'address'

// Tuyos: lo que lanzaste (consolas, terminales, contenedores). Apps: programas
// instalados. Sistema: procesos de macOS.
export type PortGroup = 'tuyo' | 'app' | 'sistema'

// La única acción que admite el puerto: terminar el proceso, detener su
// contenedor de Docker o ninguna.
export type PortAction = 'terminar' | 'detener' | null

export interface DockerContainer {
  name: string
  image: string
}

export interface ListeningPort {
  port: number
  pid: number
  process: string
  addresses: string[]
  exposure: Exposure
  consoleId: string | null
  group: PortGroup
  label: string // nombre para mostrar: la app, el contenedor o un nombre legible
  container: DockerContainer | null
  action: PortAction
}

export interface RouterRule {
  active: boolean
  proto: string
  external: string // '8080' o '8000:8010'
  target: string // 'ip:puerto'
  name: string
  protected: boolean
  externalPort: number | null // solo si external es un único puerto
  toThisMac: boolean // la IP de destino es una IPv4 de esta Mac
  internalPort: number | null // solo si el destino es un único puerto
}

export interface RouterResult {
  ok: boolean
  rules: RouterRule[] | null
  other: string[]
  output: string // lo que imprimió el comando de lectura
  actionOutput: string | null // lo que imprimió la última acción (Abrir o Cerrar), hasta la siguiente lectura
  error: string | null
  readAt: number | null // cuándo se leyeron las reglas (ms); null si no hubo lectura
}

// Nombre de un contenedor de Docker: lo único que se le pasa a `docker stop`.
const CONTAINER_NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/
export function isContainerName(x: unknown): x is string {
  return typeof x === 'string' && CONTAINER_NAME.test(x)
}
