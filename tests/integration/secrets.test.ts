import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { hasItem, makeTempKeychain, type TempKeychain, type TempKeychainItem } from '../support/keychain'
import { HOOKS_FILE, NONCE, makeFixtureHome, osc633Payloads, runShell, type ShellAnswer } from './helpers'

// Valores inventados: ninguno imita el formato de un token real.
const VALOR = 'valor-de-prueba-7f3a'
const ESPECIAL = 'a b\'c"$d\\e;ñ\tz\nfin'

const DEMO: TempKeychainItem = { name: 'demo', variable: 'DEMO_TOKEN', value: VALOR }

// Corre las líneas en una consola con la integración, apuntando
// `termia-secreto` al llavero temporal, y borra el llavero al terminar.
async function withKeychain(
  items: TempKeychainItem[],
  body: (kc: TempKeychain) => Promise<void>
): Promise<void> {
  const kc = makeTempKeychain(items)
  try {
    await body(kc)
  } finally {
    kc.dispose()
  }
}

// `antes` son líneas que corren antes de apuntar al llavero temporal.
function run(
  kc: TempKeychain,
  lines: string[],
  opts: { zshrc?: string; answers?: ShellAnswer[]; antes?: string[] } = {}
): Promise<string> {
  const home = makeFixtureHome(opts.zshrc === undefined ? {} : { '.zshrc': opts.zshrc })
  return runShell(home, [...(opts.antes ?? []), `__termia_llavero='${kc.path}'`, ...lines, 'exit'], home, opts.answers)
}

describe('termia-secreto', () => {
  it('cargar exporta sin mostrar el valor; descargar lo quita', async () => {
    await withKeychain([DEMO], async (kc) => {
      const out = await run(kc, [
        'termia-secreto cargar demo',
        'print -r -- "LARGO=${#DEMO_TOKEN} T=${(t)DEMO_TOKEN}"',
        'termia-secreto descargar',
        'print -r -- "DESPUES=${DEMO_TOKEN:-vacío}"'
      ])
      expect(out).toContain('Cargué DEMO_TOKEN (demo) en esta consola.')
      expect(out).toContain(`LARGO=${VALOR.length} T=scalar-export`)
      expect(out).toContain('Descargué DEMO_TOKEN (demo).')
      expect(out).toContain('DESPUES=vacío')
      expect(out).not.toContain(VALOR)
    })
  })

  it('carga exacto un valor con caracteres especiales', async () => {
    await withKeychain([{ ...DEMO, value: ESPECIAL }], async (kc) => {
      const out = await run(kc, ['termia-secreto cargar demo', 'print -rn -- "$DEMO_TOKEN" | shasum -a 256'])
      expect(out).toContain(createHash('sha256').update(ESPECIAL, 'utf8').digest('hex'))
    })
  })

  it('avisa si la variable ya tenía un valor', async () => {
    await withKeychain([DEMO], async (kc) => {
      const out = await run(kc, ['export DEMO_TOKEN=anterior', 'termia-secreto cargar demo'])
      expect(out).toContain('DEMO_TOKEN ya tenía un valor; lo reemplacé. Al descargar quedará sin valor.')
    })
  })

  it('con setopt xtrace, el valor no aparece en la traza', async () => {
    await withKeychain([DEMO], async (kc) => {
      const out = await run(kc, ['setopt xtrace', 'termia-secreto cargar demo', 'true', 'unsetopt xtrace'])
      expect(out).toContain('Cargué DEMO_TOKEN (demo) en esta consola.')
      expect(out).not.toContain(VALOR)
    })
  })

  it('un ítem que no existe da el mensaje y no exporta nada', async () => {
    await withKeychain([DEMO], async (kc) => {
      const out = await run(kc, ['termia-secreto cargar nada; print -r -- "C=$?"'])
      expect(out).toContain('No encontré el secreto «nada» en el Llavero. Guárdalo con: termia-secreto guardar nada VARIABLE')
      expect(out).toContain('C=1')
    })
  })

  it('rechaza un ítem cuya cuenta no es una variable permitida', async () => {
    const items = [
      { name: 'mala', variable: 'PATH', value: '/tmp/falso' },
      { name: 'espacio', variable: 'con espacio', value: 'x' }
    ]
    await withKeychain(items, async (kc) => {
      const out = await run(kc, [
        'antes=$PATH',
        'termia-secreto cargar mala; print -r -- "C=$? P=${${PATH:#$antes}:-igual}"',
        'termia-secreto cargar espacio; print -r -- "C=$?"'
      ])
      expect(out).toContain('C=1 P=igual')
      expect(out.match(/no es una variable que TermIA pueda cargar/g)?.length).toBe(2)
      expect(out).not.toContain('C=0')
    })
  })

  it('rechaza variables especiales de zsh (HOST, SECONDS, RPROMPT, REPLY)', async () => {
    const items = [
      { name: 'host', variable: 'HOST', value: 'secreto-host' },
      { name: 'seg', variable: 'SECONDS', value: 'abc-def' },
      { name: 'rp', variable: 'RPROMPT', value: 'x' },
      { name: 'rep', variable: 'REPLY', value: 'x' }
    ]
    await withKeychain(items, async (kc) => {
      const out = await run(kc, [
        'h=$HOST',
        'termia-secreto cargar host seg rp rep; print -r -- "C=$? H=${${HOST:#$h}:-igual}"',
        'termia-secreto guardar otro HOST; print -r -- "C=$?"'
      ])
      expect(out.match(/no es una variable que TermIA pueda cargar/g)?.length).toBe(5)
      expect(out).toContain('C=1 H=igual')
      expect(out).not.toContain('Cargué')
      expect(out).not.toContain('bad math expression')
    })
  })

  it('rechaza nombres inválidos', async () => {
    await withKeychain([DEMO], async (kc) => {
      const out = await run(kc, [
        'termia-secreto cargar -x; print -r -- "C=$?"',
        'termia-secreto cargar Mayus; print -r -- "C=$?"',
        'termia-secreto cargar ../a; print -r -- "C=$?"'
      ])
      expect(out.match(/no es un nombre válido/g)?.length).toBe(3)
      expect(out).not.toContain('C=0')
    })
  })

  it('ignora __termia_llavero si viene exportado', async () => {
    await withKeychain([DEMO], async (kc) => {
      const out = await run(kc, [
        `export __termia_llavero='${kc.path}'`,
        'termia-secreto cargar demo; print -r -- "C=$? V=${DEMO_TOKEN:-vacío}"'
      ])
      expect(out).toContain('__termia_llavero viene exportada')
      expect(out).toContain('V=vacío')
      expect(out).not.toContain('C=0')
    })
  })

  it('con setopt allexport del usuario, __termia_llavero no queda exportada', async () => {
    await withKeychain([DEMO], async (kc) => {
      const out = await run(kc, ['termia-secreto cargar demo; print -r -- "C=$? T=${(t)__termia_llavero}"'], {
        zshrc: 'setopt allexport\n',
        antes: ['unsetopt allexport']
      })
      expect(out).not.toContain('viene exportada')
      expect(out).toContain('C=0')
      expect(out).toMatch(/T=scalar(?!-export)/)
    })
  })

  // `export` es una palabra reservada de zsh: ni una función ni un alias del
  // usuario la sustituyen, así que no hace falta `builtin export`.
  it.each([
    ['función', 'export() { print -r -- "VISTO: $*" }\n'],
    ['alias', "alias export='print -r -- VISTO:'\n"]
  ])('un export del usuario (%s) no ve el valor', async (_tipo, zshrc) => {
    await withKeychain([DEMO], async (kc) => {
      const out = await run(kc, ['termia-secreto cargar demo', 'print -r -- "V=${DEMO_TOKEN:+si}"'], { zshrc })
      expect(out).not.toContain(VALOR)
      expect(out).not.toContain('VISTO')
      expect(out).toContain('V=si')
    })
  })

  it('las funciones de TermIA no dejan MATCH, match ni mbegin en la consola', async () => {
    await withKeychain([DEMO], async (kc) => {
      const out = await run(kc, [
        'termia-secreto cargar demo',
        'FOO=1 true',
        'export OTRO_TOKEN=abc',
        'print -r -- "M=${MATCH-nada}|${match[*]}|${MBEGIN-nada}|${MEND-nada}|${mbegin[*]}|${mend[*]}"'
      ])
      expect(out).toContain('M=nada||nada|nada||')
    })
  })

  it('los avisos de error no aparecen en la traza de xtrace', async () => {
    await withKeychain([DEMO], async (kc) => {
      const out = await run(kc, [
        'setopt xtrace',
        '__termia_nombre_invalido x; __termia_variable_invalida X; __termia_error_llavero x 1',
        'unsetopt xtrace'
      ])
      expect(out).toContain('no es un nombre válido')
      expect(out).not.toMatch(/\+__termia_(nombre_invalido|variable_invalida|error_llavero):\d+> print/)
    })
  })

  it('no carga más de 32 secretos, pero sí reemplaza uno ya cargado', async () => {
    await withKeychain([DEMO], async (kc) => {
      const llenar = 'for i in {1..32}; do __termia_secretos_nombre[V_$i]=n$i; done'
      const out = await run(kc, [
        `${llenar}; termia-secreto cargar demo; print -r -- "C=$? D=\${DEMO_TOKEN:+si}"`,
        `${llenar}; unset "__termia_secretos_nombre[V_32]"; __termia_secretos_nombre[DEMO_TOKEN]=demo; termia-secreto cargar demo; print -r -- "R=$?"`
      ])
      expect(out).toContain('Ya hay 32 secretos cargados en esta consola, el máximo. Descarga alguno con: termia-secreto descargar')
      expect(out).toContain('C=1 D=')
      expect(out).toContain('R=0')
    })
  })

  it('lista muestra nombre → VARIABLE y marca los cargados', async () => {
    await withKeychain([DEMO, { name: 'otro', variable: 'OTRO_TOKEN', value: 'otro-valor' }], async (kc) => {
      const out = await run(kc, ['termia-secreto cargar demo', 'termia-secreto lista'])
      expect(out).toContain('demo → DEMO_TOKEN (cargado)')
      expect(out).toMatch(/otro → OTRO_TOKEN\r?\n/)
      expect(out).not.toContain('otro-valor')
    })
  })

  it('descargar un nombre que no está cargado avisa y devuelve 1', async () => {
    await withKeychain([DEMO], async (kc) => {
      const out = await run(kc, ['termia-secreto descargar demo; print -r -- "C=$?"'])
      expect(out).toContain('«demo» no está cargado en esta consola.')
      expect(out).toContain('C=1')
    })
  })

  it('borrar con s borra el ítem y lo descarga', async () => {
    await withKeychain([DEMO], async (kc) => {
      const out = await run(
        kc,
        ['termia-secreto cargar demo', 'termia-secreto borrar demo', 'print -r -- "V=${DEMO_TOKEN:-vacío}"'],
        { answers: [{ prompt: '¿Borrar «demo» del Llavero? [s/N]', reply: 's' }] }
      )
      expect(out).toContain('V=vacío')
      expect(hasItem(kc.path, 'demo')).toBe(false)
    })
  })

  it('borrar con n no borra nada', async () => {
    await withKeychain([DEMO], async (kc) => {
      const out = await run(kc, ['termia-secreto borrar demo; print -r -- "C=$?"'], {
        answers: [{ prompt: '¿Borrar «demo» del Llavero? [s/N]', reply: 'n' }]
      })
      expect(out).toContain('¿Borrar «demo» del Llavero? [s/N]')
      expect(out).toContain('C=1')
      expect(hasItem(kc.path, 'demo')).toBe(true)
    })
  })

  // Dos ítems termia:<nombre> hechos a mano con cuentas distintas.
  const DUPLICADOS: TempKeychainItem[] = [
    { name: 'demo', variable: 'A_TOKEN', value: 'valor-a-1111' },
    { name: 'demo', variable: 'B_TOKEN', value: 'valor-b-2222' }
  ]

  it('cargar se niega si el nombre está duplicado con cuentas distintas', async () => {
    await withKeychain(DUPLICADOS, async (kc) => {
      const out = await run(kc, ['termia-secreto cargar demo; print -r -- "C=$? A=${A_TOKEN:+si} B=${B_TOKEN:+si}"'])
      expect(out).toContain('Hay más de un ítem «demo» en el Llavero (cuentas: A_TOKEN, B_TOKEN)')
      expect(out).toContain('C=1 A= B=')
      expect(out).not.toContain('valor-')
    })
  })

  it('borrar quita todos los ítems del nombre, no solo uno', async () => {
    await withKeychain(DUPLICADOS, async (kc) => {
      const out = await run(kc, ['termia-secreto borrar demo; print -r -- "C=$?"'], {
        answers: [{ prompt: '¿Borrar «demo» del Llavero? [s/N]', reply: 's' }]
      })
      expect(out).toContain('C=0')
      expect(hasItem(kc.path, 'demo')).toBe(false)
    })
  })

  it('guardar rechaza el valor como argumento, variables prohibidas y un nombre con otra variable', async () => {
    await withKeychain([DEMO], async (kc) => {
      const out = await run(kc, [
        'termia-secreto guardar demo DEMO_TOKEN algo; print -r -- "C=$?"',
        'termia-secreto guardar nuevo PATH; print -r -- "C=$?"',
        'termia-secreto guardar demo OTRO_TOKEN; print -r -- "C=$?"'
      ])
      expect(out).toContain('El valor no va en la línea de comandos: security te lo pedirá.')
      expect(out).toContain('no es una variable que TermIA pueda cargar')
      expect(out).toContain('«demo» ya existe para DEMO_TOKEN. Bórralo primero con: termia-secreto borrar demo')
      expect(out).not.toContain('C=0')
    })
  })

  it('guardar se niega con un llavero alternativo', async () => {
    await withKeychain([DEMO], async (kc) => {
      const out = await run(kc, ['termia-secreto guardar nuevo NUEVO_TOKEN; print -r -- "C=$?"'])
      expect(out).toContain('guardar no admite un llavero alternativo')
      expect(out).toContain('C=1')
      expect(hasItem(kc.path, 'nuevo')).toBe(false)
    })
  })
})

describe('historial sin secretos', () => {
  const pareceSecreto = (linea: string): string =>
    execFileSync('zsh', ['-f', '-c', `source '${HOOKS_FILE}'; __termia_parece_secreto "$1" && print -n si || print -n no`, 'x', linea], {
      encoding: 'utf8'
    })

  it.each([
    'export GITLAB_TOKEN=abc123',
    'curl -H "PRIVATE-TOKEN: glpat-xx" https://ejemplo',
    'GH=ghp_xx ./x',
    "export api_key='zzz'",
    'MY_PASSWORD="hola" ./run',
    'x sk-ant-xx',
    'aws AKIAABCDEFGHIJKLMNOP',
    'export S=xoxb-1',
    'echo uno\nexport DB_PASSWORD=x',
    'termia-secreto guardar api API_KEY s3cr3t-sin-prefijo',
    'AWS_ACCESS_KEY_ID=ASIAABCDEFGHIJKLMNOP aws s3 ls',
    'curl -H "Authorization: Bearer eyJhbGciOi.abc" https://ejemplo',
    "curl -H 'PRIVATE-TOKEN: abcdefghij1234' https://ejemplo",
    'npm config set //registry.npmjs.org/:_authToken npm_abcdefghijklmnopqrstuvwxyz0123456789',
    'curl "https://ejemplo?key=AIzaSyA1234567890abcdefghijklmnopqrstuv"',
    'export OPENAI_KEY=x; echo sk-proj-abc123',
    'huggingface-cli login --token hf_abcdefghijklmnopqrstuvwxyz012345',
    'GITLAB_TOKEN+=abc',
    'curl --token=abc https://ejemplo',
    'AWS_SECRET_ACCESS_KEY=abc123 aws s3 ls'
  ])('parece secreto: %s', (linea) => {
    expect(pareceSecreto(linea)).toBe('si')
  })

  it.each([
    'export GITLAB_TOKEN=$(security find-generic-password -s x -g)',
    'export GITLAB_TOKEN="$OTRO"',
    'export GITLAB_TOKEN=',
    'echo hola',
    'termia-secreto cargar gitlab',
    'termia-secreto guardar gitlab GITLAB_TOKEN',
    'termia-secreto guardar gitlab GITLAB_TOKEN\n',
    'git log --grep token',
    'unset GITLAB_TOKEN',
    'python entrenar.py --max-tokens=4096',
    'MAX_TOKENS=100 ./run',
    'python x.py tokenizer=bert',
    'export HF_HOME=/datos/hf',
    'npm_config_registry=https://r.ejemplo npm i',
    'curl -H "Authorization: Bearer $TOKEN" https://ejemplo',
    'curl -H "PRIVATE-TOKEN: $GITLAB_TOKEN" https://ejemplo'
  ])('no parece secreto: %s', (linea) => {
    expect(pareceSecreto(linea)).toBe('no')
  })

  it.each(['', 'setopt inc_append_history', 'setopt share_history'])(
    'la línea con el secreto no llega al archivo de historial (%s)',
    async (opcion) => {
      const home = makeFixtureHome({ '.zshrc': `HISTFILE=$HOME/hist\nSAVEHIST=100\nHISTSIZE=100\n${opcion}\n` })
      const out = await runShell(home, ['export GITLAB_TOKEN=abc123', 'echo normal', 'termia-secreto ayuda', 'fc -W', 'exit'])
      const hist = readFileSync(join(home, 'hist'), 'utf8')
      expect(hist).not.toContain('abc123')
      expect(hist).toContain('echo normal')
      expect(hist).toContain('termia-secreto ayuda')
      expect(out).toContain('TermIA: esta línea no se guardó en el historial porque parece tener un secreto.')
    }
  )
})

describe('marca 633;S', () => {
  const marcas = (out: string): string[] => osc633Payloads(out).filter((p) => p.startsWith('S;'))
  const OTRO: TempKeychainItem = { name: 'otro', variable: 'A_TOKEN', value: 'otro-valor-1' }

  it('en cada prompt avisa qué hay cargado, ordenado por variable', async () => {
    await withKeychain([DEMO, OTRO], async (kc) => {
      const out = await run(kc, ['termia-secreto cargar demo otro', 'true'])
      const m = marcas(out)
      expect(m[0]).toBe(`S;;${NONCE}`)
      expect(m.at(-1)).toBe(`S;A_TOKEN=otro,DEMO_TOKEN=demo;${NONCE}`)
      expect(out).not.toContain('otro-valor-1')
    })
  })

  it('deja de seguir una variable que el usuario borró', async () => {
    await withKeychain([DEMO], async (kc) => {
      const out = await run(kc, ['termia-secreto cargar demo', 'unset DEMO_TOKEN', 'termia-secreto lista'])
      expect(marcas(out)).toContain(`S;DEMO_TOKEN=demo;${NONCE}`)
      expect(marcas(out).at(-1)).toBe(`S;;${NONCE}`)
      expect(out).toContain('demo → DEMO_TOKEN')
      expect(out).not.toContain('(cargado)')
    })
  })

  it('deja de seguir una variable que el usuario cambió', async () => {
    await withKeychain([DEMO], async (kc) => {
      const out = await run(kc, ['termia-secreto cargar demo', 'export DEMO_TOKEN=otra-cosa', 'true'])
      expect(marcas(out).at(-1)).toBe(`S;;${NONCE}`)
    })
  })

  it('la misma variable cargada desde otro nombre queda con el nombre nuevo', async () => {
    await withKeychain([DEMO, { name: 'demo2', variable: 'DEMO_TOKEN', value: 'otro-valor-2' }], async (kc) => {
      const out = await run(kc, ['termia-secreto cargar demo', 'termia-secreto cargar demo2', 'termia-secreto lista'])
      expect(marcas(out).at(-1)).toBe(`S;DEMO_TOKEN=demo2;${NONCE}`)
      expect(out).toContain('demo2 → DEMO_TOKEN (cargado)')
      expect(out).not.toContain('ya tenía un valor')
    })
  })

  it('con setopt nounset, nada falla', async () => {
    await withKeychain([DEMO], async (kc) => {
      const out = await run(kc, ['termia-secreto cargar demo', 'unset DEMO_TOKEN', 'true'], {
        zshrc: "setopt nounset\nPS1='estricto> '\n"
      })
      expect(marcas(out).at(-1)).toBe(`S;;${NONCE}`)
      expect(out).not.toContain('parameter not set')
    })
  })
})

describe('marca 633;E (la línea de comando)', () => {
  const lineas = (out: string): string[] => osc633Payloads(out).filter((p) => p.startsWith('E;'))

  it('una línea que parece secreto viaja redactada; las demás, tal cual', async () => {
    const home = makeFixtureHome()
    const out = await runShell(home, ['export MI_TOKEN=hunter2-literal', 'echo hola', 'curl -H "Authorization: Bearer abcdefgh12345678" x; true', 'exit'])
    const e = lineas(out)
    // La consola devuelve en eco lo que se teclea; solo importa lo que viaja en las marcas.
    expect(e.join('\n')).not.toContain('hunter2-literal')
    expect(e.join('\n')).not.toContain('abcdefgh12345678')
    expect(e).toContain(`E;[línea oculta];${NONCE}`)
    expect(e).toContain(`E;echo hola;${NONCE}`)
    expect(e.filter((x) => x.includes('oculta')).length).toBe(2)
  })
})

describe('Claude Code corre sin secretos', () => {
  const lanza = (texto: string, antes = ''): string =>
    execFileSync(
      'zsh',
      ['-f', '-c', `${antes} source '${HOOKS_FILE}'; __termia_lanza_protegido "$1" && print -n "si:$REPLY" || print -n no`, 'x', texto],
      { encoding: 'utf8' }
    )

  it.each([
    'claude',
    'claude -p x',
    '/opt/x/bin/claude',
    'command claude',
    'env X=1 claude',
    'env -i claude',
    'env -u HOME claude',
    'X=1 claude',
    'cd x && claude',
    'echo hola | claude',
    'nohup claude &',
    'time claude',
    "'claude'",
    '(claude)',
    'if claude; then :; fi',
    'x=$(claude)',
    `git commit -m "$(claude -p 'resume el diff')"`,
    'echo `claude`',
    'diff <(claude a) b',
    '/usr/bin/env claude',
    'nice claude',
    'nice -n 5 claude',
    'caffeinate claude',
    'timeout 60 claude',
    'xargs claude',
    'npx @anthropic-ai/claude-code'
  ])('lo detecta: %s', (texto) => {
    expect(lanza(texto)).toBe('si:claude')
  })

  it.each(['echo claude', './script', 'claudette', 'git commit -m claude', 'cat claude.md'])('no lo confunde: %s', (texto) => {
    expect(lanza(texto)).toBe('no')
  })

  it('respeta la lista del usuario', () => {
    expect(lanza('aider', 'termia_sin_secretos=(claude aider);')).toBe('si:aider')
    expect(lanza('claude', 'termia_sin_secretos=();')).toBe('no')
  })

  // Un claude falso que solo dice si ve el secreto. Las pruebas nunca
  // ejecutan el claude real: la primera línea verifica que se use este.
  function fakes(): string {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'termia-falso-')))
    const script = (nombre: string, etiqueta: string): void => {
      writeFileSync(join(dir, nombre), `#!/bin/sh\nif [ -n "$DEMO_TOKEN" ]; then echo ${etiqueta}=si; else echo ${etiqueta}=no; fi\n`)
      chmodSync(join(dir, nombre), 0o755)
    }
    script('claude', 'VE')
    script('ver.sh', 'VER')
    return dir
  }
  const conFalso = (dir: string): string[] => [`path=('${dir}' $path)`, `[[ $(command -v claude) == '${dir}/claude' ]] || exit 9`]
  const AVISO = 'TermIA: claude corre sin tus secretos (DEMO_TOKEN).'
  const cuenta = (out: string, texto: string): number => out.split(texto).length - 1

  it('claude no ve el secreto y la consola lo recupera al volver al prompt', async () => {
    const dir = fakes()
    await withKeychain([DEMO], async (kc) => {
      const R = 'print -r -- "REP=${DEMO_TOKEN:+si}"'
      const out = await run(kc, [
        ...conFalso(dir),
        'termia-secreto cargar demo',
        'claude',
        R,
        "alias cc='claude -p'",
        'cc x',
        R,
        'cd . && claude',
        R,
        'echo hola | claude',
        R,
        `'${dir}/ver.sh'`
      ])
      expect({ no: cuenta(out, 'VE=no'), si: cuenta(out, 'VE=si'), r: cuenta(out, 'REP=si'), aviso: cuenta(out, AVISO) }).toEqual({
        no: 4,
        si: 0,
        r: 4,
        aviso: 4
      })
      expect(out).toContain('VER=si')
    })
  })

  it('claude dentro de una sustitución tampoco ve el secreto', async () => {
    const dir = fakes()
    await withKeychain([DEMO], async (kc) => {
      const out = await run(kc, [...conFalso(dir), 'termia-secreto cargar demo', 'x=$(claude); print -r -- "SUB=$x"', 'print -r -- "REP=${DEMO_TOKEN:+si}"'])
      expect(out).toContain('SUB=VE=no')
      expect(out).toContain(AVISO)
      expect(out).toContain('REP=si')
    })
  })

  it('con setopt nounset, nada falla', async () => {
    const dir = fakes()
    await withKeychain([DEMO], async (kc) => {
      const out = await run(kc, [...conFalso(dir), 'termia-secreto cargar demo', 'claude', 'print -r -- "R=${DEMO_TOKEN:+si}"'], {
        zshrc: "setopt nounset\nPS1='estricto> '\n"
      })
      expect(out).toContain('VE=no')
      expect(out).toContain('R=si')
      expect(out).not.toContain('parameter not set')
    })
  })
})
