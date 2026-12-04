import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

// El instalador de un comando (`curl … | bash`) corrido de verdad con la bash de
// macOS, contra un GitHub falso y en una carpeta temporal. Los `rm`, `ditto` y
// `sudo` falsos se niegan a tocar algo fuera de esa carpeta, y `mktemp` crea ahí.

const SCRIPT = join(__dirname, '../../scripts/instalar-desde-github.sh')
const ZIP = 'TermIA-9.9.9-arm64.zip'

const FAKES: Record<string, string> = {
  uname: '[ "$1" = -m ] && echo arm64 || echo Darwin',
  sw_vers: 'echo 15.1',
  pgrep: 'exit 1',
  mktemp: '[ "$1" = -d ] && exec /usr/bin/mktemp -d "$FAKE/tmp/tmp.XXXXXX"; exit 1',
  open: 'echo "$@" >> "$FAKE/abierto"',
  sudo: 'echo "sudo no debía usarse: $*" >&2; exit 1',
  curl: [
    'out=""; url=""',
    'while [ $# -gt 0 ]; do',
    '  case "$1" in -o|-H) [ "$1" = -o ] && out="$2"; shift 2 ;; -*) shift ;; *) url="$1"; shift ;; esac',
    'done',
    'case "$url" in',
    '  https://api.github.com/*) src="$FAKE/release.json" ;;',
    '  *SHA256SUMS.txt) src="$FAKE/SHA256SUMS.txt" ;;',
    `  *${ZIP}) src="$FAKE/${ZIP}" ;;`,
    '  *) echo "dirección inesperada: $url" >&2; exit 22 ;;',
    'esac',
    'if [ -n "$out" ]; then /bin/cp "$src" "$out"; else /bin/cat "$src"; fi'
  ].join('\n'),
  rm: [
    'for a in "$@"; do case "$a" in -*|"$FAKE"/*) ;; *) echo "rm fuera de la prueba: $a" >&2; exit 1 ;; esac; done',
    'exec /bin/rm "$@"'
  ].join('\n'),
  ditto: [
    'for a in "$@"; do last="$a"; done',
    'case "$last" in "$FAKE"/*) ;; *) echo "ditto fuera de la prueba: $last" >&2; exit 1 ;; esac',
    'exec /usr/bin/ditto "$@"'
  ].join('\n')
}

let fake = ''
afterEach(() => {
  if (fake) rmSync(fake, { recursive: true, force: true })
  fake = ''
})

function world(): { bin: string; dest: string } {
  fake = realpathSync(mkdtempSync(join(tmpdir(), 'termia-instalador-')))
  const bin = join(fake, 'bin')
  mkdirSync(bin)
  for (const [name, body] of Object.entries(FAKES)) {
    writeFileSync(join(bin, name), `#!/bin/bash\n${body}\n`)
    chmodSync(join(bin, name), 0o755)
  }
  mkdirSync(join(fake, 'tmp'))
  mkdirSync(join(fake, 'Applications'))
  const app = join(fake, 'fuente', 'TermIA.app', 'Contents')
  mkdirSync(app, { recursive: true })
  writeFileSync(join(app, 'version'), '9.9.9\n')
  execFileSync('/usr/bin/ditto', ['-c', '-k', '--keepParent', join(fake, 'fuente', 'TermIA.app'), join(fake, ZIP)])
  const sum = createHash('sha256').update(readFileSync(join(fake, ZIP))).digest('hex')
  writeFileSync(join(fake, 'SHA256SUMS.txt'), `${sum}  ${ZIP}\n`)
  const base = 'https://github.com/slackwero/termia/releases/download/v9.9.9'
  const assets = [ZIP, 'SHA256SUMS.txt'].map((n) => ({ name: n, browser_download_url: `${base}/${n}` }))
  writeFileSync(join(fake, 'release.json'), JSON.stringify({ tag_name: 'v9.9.9', assets }, null, 2))
  return { bin, dest: join(fake, 'Applications', 'TermIA.app') }
}

describe('el instalador de un comando', () => {
  it('con un idioma UTF-8 baja, comprueba e instala, como lo corre `curl … | bash`', () => {
    const { bin, dest } = world()
    const run = spawnSync('/bin/bash', [], {
      input: readFileSync(SCRIPT),
      encoding: 'utf8',
      env: {
        PATH: `${bin}:/usr/bin:/bin`,
        HOME: fake,
        TMPDIR: join(fake, 'tmp'),
        LANG: 'en_US.UTF-8',
        LC_ALL: 'en_US.UTF-8',
        FAKE: fake,
        TERMIA_DESTINO: dest
      }
    })
    expect(run.stderr).not.toMatch(/unbound variable|fuera de la prueba|sudo no debía/)
    expect(run.stdout).toContain(`Bajando ${ZIP}…`)
    expect(run.stdout).toContain(`Instalando en ${dest}…`)
    expect(run.stdout).toContain(`Listo: TermIA quedó en ${dest}.`)
    expect(run.status).toBe(0)
    expect(readFileSync(join(dest, 'Contents', 'version'), 'utf8')).toBe('9.9.9\n')
    expect(readFileSync(join(fake, 'abierto'), 'utf8').trim()).toBe(dest)
    expect(readdirSync(join(fake, 'tmp'))).toEqual([])
  }, 20_000)
})
