import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// El nonce que autentica las marcas de una consola no puede ir en el entorno de
// la shell: cualquier programa del usuario lo leería con `ps -E`. Va en un
// archivo de un solo uso (0600, dentro de una carpeta 0700 propia de la consola)
// que la shell lee y borra al arrancar; en el entorno solo queda la ruta, que
// ya no sirve. Devuelve la ruta del archivo.
export function writeNonceFile(nonce: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'termia-nonce-'))
  const file = join(dir, 'nonce')
  writeFileSync(file, nonce, { mode: 0o600, flag: 'wx' })
  return file
}
