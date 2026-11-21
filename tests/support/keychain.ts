import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const SECURITY = '/usr/bin/security'

export interface TempKeychainItem {
  name: string
  variable: string
  value: string
}

export interface TempKeychain {
  path: string
  dispose(): void
}

// Un llavero descartable en una carpeta temporal, para que las pruebas nunca
// toquen el llavero de sesión. `security create-keychain` no lo agrega a la
// lista de llaveros del usuario, y `security` lee los ítems que él mismo creó
// sin abrir diálogos. Los valores de prueba son inventados.
export function makeTempKeychain(items: TempKeychainItem[]): TempKeychain {
  const dir = mkdtempSync(join(tmpdir(), 'termia-llavero-'))
  const path = join(dir, 'prueba.keychain-db')
  execFileSync(SECURITY, ['create-keychain', '-p', randomBytes(12).toString('hex'), path])
  // Sin bloqueo automático: una prueba lenta no debe encontrarlo cerrado.
  execFileSync(SECURITY, ['set-keychain-settings', path])
  for (const item of items) addItem(path, item)
  return {
    path,
    dispose() {
      try {
        execFileSync(SECURITY, ['delete-keychain', path], { stdio: 'ignore' })
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    }
  }
}

export function addItem(path: string, item: TempKeychainItem): void {
  execFileSync(SECURITY, [
    'add-generic-password',
    '-a',
    item.variable,
    '-s',
    `termia:${item.name}`,
    '-l',
    `TermIA: ${item.name}`,
    '-w',
    item.value,
    path
  ])
}

// ¿Existe el ítem en el llavero temporal?
export function hasItem(path: string, name: string): boolean {
  try {
    execFileSync(SECURITY, ['find-generic-password', '-s', `termia:${name}`, path], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}
