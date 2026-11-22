import type { RouterRule } from '../../shared/ports'

// Lo que dice la línea; PortsService agrega si apunta a esta Mac.
export type ParsedRule = Omit<RouterRule, 'toThisMac' | 'internalPort'>

const RULE = /^(ON|OFF)\s+(\S+)\s+(\S+)\s+->\s+(\S+)\s+(.+?)(\s+\[protegida\])?\s*$/

function singlePort(external: string): number | null {
  if (!/^\d{1,5}$/.test(external)) return null
  const n = Number(external)
  return n >= 1 && n <= 65535 ? n : null
}

// Contrato genérico del comando «listar»: una regla por línea,
// `ON|OFF <proto> <externo> -> <ip>:<interno> <nombre> [protegida]`.
// `(sin reglas)` y cualquier otra línea van a `other`.
export function parseRouterList(stdout: string): { rules: ParsedRule[]; other: string[] } {
  const rules: ParsedRule[] = []
  const other: string[] = []
  for (const raw of stdout.split('\n')) {
    const line = raw.trim()
    if (!line) continue
    const m = RULE.exec(line)
    if (!m) {
      other.push(line)
      continue
    }
    rules.push({
      active: m[1] === 'ON',
      proto: m[2]!,
      external: m[3]!,
      target: m[4]!,
      name: m[5]!,
      protected: m[6] !== undefined,
      externalPort: singlePort(m[3]!)
    })
  }
  return { rules, other }
}
