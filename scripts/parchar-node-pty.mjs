// Corrige una fuga de node-pty 1.1.0 en macOS antes de que electron-rebuild lo
// compile (corre en postinstall).
//
// Para lanzar cada consola, node-pty abre primero una pseudoterminal de relleno
// (low_fds) y al terminar no la cierra: el bucle de limpieza parte en `count`,
// que vale 0, y nunca entra. Cada consola deja así una pseudoterminal abierta
// hasta que TermIA se cierra. Con unas 500 se agota el cupo del sistema
// (kern.tty.ptmx_max = 511) y ninguna consola nueva arranca: "posix_spawnp failed.".
//
// node-pty 1.2.0 (todavía beta) trae el arreglo. Al pasar a esa versión, este
// script avisa que sobra y se puede borrar junto con su paso en postinstall.
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const file = join(root, 'node_modules', 'node-pty', 'src', 'unix', 'pty.cc')

const BUGGY = `  for (; count > 0; count--) {
    close(low_fds[count]);
  }`

// Cierra todas las que se abrieron. El tope de 3 cubre el caso en que fallan
// las tres: ahí `count` llega a 3 y low_fds[3] queda fuera del arreglo.
const FIXED = `  for (size_t i = 0; i <= count && i < 3; i++) {
    if (low_fds[i] >= 0) close(low_fds[i]);
  }`

const UPSTREAM_FIX = 'for (size_t i = 0; i <= count; i++)'

const source = readFileSync(file, 'utf8')

if (source.includes(FIXED)) {
  console.log('[parchar-node-pty] el arreglo ya estaba aplicado')
} else if (source.includes(UPSTREAM_FIX)) {
  console.log('[parchar-node-pty] esta versión de node-pty ya trae el arreglo: el script sobra')
} else if (source.includes(BUGGY)) {
  writeFileSync(file, source.replace(BUGGY, FIXED))
  console.log('[parchar-node-pty] arreglo aplicado: cada consola cierra su pseudoterminal de relleno')
} else {
  console.error(`[parchar-node-pty] no encontré el código a corregir en ${file}.`)
  console.error('Revisar si la versión nueva de node-pty sigue dejando abiertas las pseudoterminales.')
  process.exit(1)
}
