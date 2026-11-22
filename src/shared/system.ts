// Contratos del sistema: quién mantiene despierta la Mac y los servicios del usuario.

export interface AwakeHolder {
  pid: number
  process: string
  kinds: string[] // p. ej. ['PreventUserIdleSystemSleep']
  since: string | null // como lo imprime pmset: '00:10:00'
  parent: string | null // nombre del proceso padre
  orphan: boolean // su padre es launchd (PID 1)
  own: boolean // es el caffeinate de TermIA
}

export type ServiceState = 'on' | 'off' | 'unknown'

export interface ServiceStatus {
  index: number
  name: string
  state: ServiceState
  busy: boolean
  lastError: string | null
  detail: string | null
  canStart: boolean
  canStop: boolean
  canDetail: boolean
}

export type ServiceAction = 'start' | 'stop' | 'detail'

export interface SystemSnapshot {
  awake: boolean
  holders: AwakeHolder[]
  services: ServiceStatus[]
  configError: string | null
  dataDir: string // carpeta de datos de TermIA, donde vive config.json
}
