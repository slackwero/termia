// Puertos TCP que escuchan en esta Mac y reglas de reenvío del router.
export type Exposure = 'all' | 'local' | 'address'

export interface ListeningPort {
  port: number
  pid: number
  process: string
  addresses: string[]
  exposure: Exposure
  consoleId: string | null
}

export interface RouterRule {
  active: boolean
  proto: string
  external: string // '8080' o '8000:8010'
  target: string // 'ip:puerto'
  name: string
  protected: boolean
  externalPort: number | null // solo si external es un único puerto
}

export interface RouterResult {
  ok: boolean
  rules: RouterRule[] | null
  other: string[]
  output: string
  error: string | null
}
