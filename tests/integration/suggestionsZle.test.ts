import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { interactiveShell, makeFixtureHome, pantalla, stripAnsi, type InteractiveShell } from './helpers'

// El texto tenue y las teclas de las sugerencias en línea, en una zsh real con
// la integración de TermIA, dentro de un PTY. Lo que se ve se comprueba en la
// pantalla que deja la salida (ver `pantalla`): el texto tenue va entre ⟦ y ⟧.

const PROMPT = /\x1b\]133;A;[^\x07]*\x07/
// El gris del texto tenue: fg=8 (brightBlack).
const TENUE = /\x1b\[(?:90|38;5;8)m/

const abiertas: InteractiveShell[] = []
afterEach(() => {
  for (const sh of abiertas.splice(0)) sh.close()
})

async function abrir(home: string, env?: Record<string, string>): Promise<InteractiveShell> {
  const sh = interactiveShell(home, { env })
  abiertas.push(sh)
  await sh.waitFor(PROMPT)
  // El prompt se dibuja después de la marca.
  await sh.waitFor(/fixture> /)
  return sh
}

// Corre una línea y espera el prompt siguiente. Devuelve la salida desde que se
// escribió la línea, hasta ese prompt incluido.
async function correr(sh: InteractiveShell, linea: string): Promise<string> {
  const m = sh.mark()
  sh.write(`${linea}\r`)
  return sh.waitFor(new RegExp(`${PROMPT.source}[^]*fixture> `), m)
}

// Espera un momento y devuelve lo que se mostró desde `from`: para comprobar
// que algo no aparece.
async function calma(sh: InteractiveShell, from: number, ms = 400): Promise<string> {
  await new Promise((r) => setTimeout(r, ms))
  return sh.waitFor(/[^]*/, from)
}

const verPantalla = async (sh: InteractiveShell): Promise<string[]> => pantalla(await sh.waitFor(/[^]*/)).filas

// La fila del cursor, tal como se ve.
async function lineaActual(sh: InteractiveShell): Promise<string> {
  const p = pantalla(await sh.waitFor(/[^]*/))
  return p.filas[p.cursor.fila] ?? ''
}

// Espera hasta que la fila del cursor se vea exactamente así.
async function verLinea(sh: InteractiveShell, esperada: string, ms = 5000): Promise<void> {
  const fin = Date.now() + ms
  let vista = ''
  while (Date.now() < fin) {
    vista = await lineaActual(sh)
    if (vista === esperada) return
    await new Promise((r) => setTimeout(r, 30))
  }
  throw new Error(`La línea del cursor no llegó a verse ${JSON.stringify(esperada)}; se ve ${JSON.stringify(vista)}`)
}

const conArchivo = (): string => makeFixtureHome({ 'archivo-unico.txt': 'contenido-unico\n' })

describe('sugerencias en línea: lo que se ve', () => {
  it('después de mkdir x, el prompt vacío muestra cd x en texto tenue', async () => {
    const sh = await abrir(makeFixtureHome())
    const m = sh.mark()
    sh.write('mkdir x\r')
    await verLinea(sh, 'fixture> ⟦cd x⟧')
    // El gris del tema: fg=8.
    expect(await calma(sh, m, 0)).toMatch(TENUE)
  })

  it('Tab pone la sugerencia en la línea, sin correrla, y Enter la corre', async () => {
    const home = makeFixtureHome()
    const sh = await abrir(home)
    sh.write('mkdir x\r')
    await verLinea(sh, 'fixture> ⟦cd x⟧')
    const m = sh.mark()
    sh.write('\t')
    await verLinea(sh, 'fixture> cd x')
    // Aceptar no corre nada: no hay marca de comando.
    expect(await calma(sh, m)).not.toContain('\x1b]133;C;')
    await correr(sh, '')
    const out = await correr(sh, 'pwd')
    expect(out).toContain(`${home}/x\r\n`)
  })

  it('sin sugerencia, Tab completa como siempre', async () => {
    const sh = await abrir(conArchivo())
    sh.write('cat archivo-u\t')
    await verLinea(sh, 'fixture> cat archivo-unico.txt')
    expect(stripAnsi(await correr(sh, ''))).toContain('contenido-unico')
  })

  it('Enter corre solo lo escrito, y el texto tenue no queda en la pantalla', async () => {
    const sh = await abrir(makeFixtureHome())
    await correr(sh, 'echo abcdef')
    sh.write('echo abc')
    await verLinea(sh, 'fixture> echo abc⟦def⟧')
    await correr(sh, '')
    const filas = await verPantalla(sh)
    const i = filas.lastIndexOf('fixture> echo abc')
    expect(i).toBeGreaterThan(-1)
    expect(filas[i + 1]).toBe('abc')
    expect(filas.join('\n')).not.toContain('⟦')
  })

  it('Ctrl-C con texto tenue a la vista no lo deja en la pantalla', async () => {
    const sh = await abrir(makeFixtureHome())
    await correr(sh, 'echo abcdef')
    sh.write('echo abc')
    await verLinea(sh, 'fixture> echo abc⟦def⟧')
    const m = sh.mark()
    sh.write('\x03')
    await sh.waitFor(new RegExp(`${PROMPT.source}[^]*fixture> `), m)
    await calma(sh, 0)
    const filas = await verPantalla(sh)
    expect(filas).toContain('fixture> echo abc')
    expect(filas.join('\n')).not.toContain('⟦')
  })

  it.each([
    ['con texto tenue', true],
    ['sin texto tenue', false]
  ])('Ctrl-C en el prompt (%s) no se salta ningún gancho del prompt', async (_nombre, conTenue) => {
    // Sin una función precmd(), como casi todos: el primer gancho es el de TermIA.
    const home = makeFixtureHome({
      '.zshrc': "PS1='fixture> '\nautoload -Uz add-zsh-hook\nmi_precmd() { print -r -- GANCHO-PROPIO }\nadd-zsh-hook precmd mi_precmd\n"
    })
    const sh = await abrir(home)
    if (conTenue) {
      await correr(sh, 'echo abcdef')
      sh.write('echo abc')
      await verLinea(sh, 'fixture> echo abc⟦def⟧')
    } else {
      sh.write('echo abc')
      await verLinea(sh, 'fixture> echo abc')
    }
    const m = sh.mark()
    sh.write('\x03')
    await sh.waitFor(new RegExp(`${PROMPT.source}[^]*GANCHO-PROPIO[^]*fixture> `), m)
    expect(await correr(sh, 'print -r -- "rc=$?"')).toContain('rc=')
  })

  it('Ctrl-G con texto tenue a la vista no lo deja en la pantalla', async () => {
    const sh = await abrir(makeFixtureHome())
    await correr(sh, 'echo abcdef')
    sh.write('echo abc')
    await verLinea(sh, 'fixture> echo abc⟦def⟧')
    const m = sh.mark()
    sh.write('\x07')
    await sh.waitFor(new RegExp(`${PROMPT.source}[^]*fixture> `), m)
    await calma(sh, 0)
    const filas = await verPantalla(sh)
    expect(filas).toContain('fixture> echo abc')
    expect(filas.join('\n')).not.toContain('⟦')
  })

  it('Ctrl-R no muestra el texto tenue mientras busca', async () => {
    const sh = await abrir(makeFixtureHome())
    await correr(sh, 'echo abcdef')
    sh.write('echo abc')
    await verLinea(sh, 'fixture> echo abc⟦def⟧')
    const m = sh.mark()
    sh.write('\x12')
    await sh.waitFor(/bck-i-search/, m)
    await calma(sh, 0)
    const filas = await verPantalla(sh)
    expect(filas.filter((f) => f === 'fixture> echo abcdef')).toHaveLength(1)
    expect(filas).toContain('fixture> echo abc')
    expect(filas.join('\n')).not.toContain('⟦')
  })

  it('un minibuffer (replace-string) no muestra texto tenue', async () => {
    const home = makeFixtureHome({
      '.zshrc': "PS1='fixture> '\nautoload -Uz replace-string\nzle -N replace-string\nbindkey '^Xr' replace-string\n"
    })
    const sh = await abrir(home)
    await correr(sh, 'echo abcdef')
    sh.write('\x18r')
    await verLinea(sh, 'Replace:')
    sh.write('ech')
    await verLinea(sh, 'Replace: ech')
    await calma(sh, 0)
    expect(await lineaActual(sh)).toBe('Replace: ech')
  })

  it('Ctrl-C sigue cortando lo que corre la propia shell', async () => {
    const sh = await abrir(makeFixtureHome())
    const m = sh.mark()
    sh.write('while true; do :; done\r')
    await sh.waitFor(/\x1b\]133;C;/, m)
    sh.write('\x03')
    await sh.waitFor(new RegExp(`${PROMPT.source}[^]*fixture> `), m)
  })

  it('→ con el cursor en medio de la línea solo mueve el cursor', async () => {
    const sh = await abrir(makeFixtureHome())
    await correr(sh, 'echo abcdef')
    sh.write('echo abc')
    await verLinea(sh, 'fixture> echo abc⟦def⟧')
    sh.write('\x1b[D\x1b[D\x1b[CZ')
    await verLinea(sh, 'fixture> echo abZc')
    expect(stripAnsi(await correr(sh, ''))).toContain('abZc\r\n')
  })

  it.each([
    ['→', '\x1b[C'],
    ['→ en modo aplicación', '\x1bOC'],
    ['Fin', '\x1b[F'],
    ['Fin en modo aplicación', '\x1bOF']
  ])('%s al final de la línea acepta la sugerencia', async (_nombre, tecla) => {
    const home = makeFixtureHome()
    const sh = await abrir(home)
    sh.write('mkdir y\r')
    await verLinea(sh, 'fixture> ⟦cd y⟧')
    sh.write(tecla)
    await verLinea(sh, 'fixture> cd y')
    await correr(sh, '')
    expect(await correr(sh, 'pwd')).toContain(`${home}/y\r\n`)
  })

  it('al recorrer el historial con ↑ no hay texto tenue', async () => {
    const sh = await abrir(makeFixtureHome())
    // Sin la regla, ↑ traería «mkdir u» con «vw» en tenue.
    await correr(sh, 'mkdir uvw')
    sh.write('mkdir u\r')
    await verLinea(sh, 'fixture> ⟦cd u⟧')
    sh.write('\x1b[A')
    await verLinea(sh, 'fixture> mkdir u')
    await calma(sh, 0)
    expect(await lineaActual(sh)).toBe('fixture> mkdir u')
  })

  it('con eñes, el texto tenue empieza justo después de lo escrito', async () => {
    const sh = await abrir(makeFixtureHome())
    await correr(sh, 'echo año')
    sh.write('echo a')
    await verLinea(sh, 'fixture> echo a⟦ño⟧')
    sh.write('ñ')
    await verLinea(sh, 'fixture> echo añ⟦o⟧')
    expect(stripAnsi(await correr(sh, ''))).toContain('añ\r\n')
  })

  it('después de mkdir año, escribir cd a deja ño en tenue', async () => {
    const sh = await abrir(makeFixtureHome())
    sh.write('mkdir año\r')
    await verLinea(sh, 'fixture> ⟦cd año⟧')
    sh.write('cd a')
    await verLinea(sh, 'fixture> cd a⟦ño⟧')
  })

  it('pegar varias líneas funciona igual que sin sugerencias', async () => {
    const sh = await abrir(makeFixtureHome())
    sh.write('mkdir p\r')
    await verLinea(sh, 'fixture> ⟦cd p⟧')
    const m = sh.mark()
    sh.write('\x1b[200~echo uno\necho dos\x1b[201~')
    await sh.waitFor(/dos/, m)
    expect(stripAnsi(await correr(sh, ''))).toMatch(/uno\r\n[^]*dos\r\n/)
    expect((await verPantalla(sh)).join('\n')).not.toContain('⟦')
  })

  it('vared no muestra texto tenue', async () => {
    const sh = await abrir(makeFixtureHome())
    // Sin la regla, vared mostraría «-mundo» en tenue después de «hola».
    await correr(sh, 'hola-mundo')
    sh.write('x=hola; vared x\r')
    await verLinea(sh, 'hola')
    await calma(sh, 0)
    expect(await lineaActual(sh)).toBe('hola')
    await correr(sh, '')
    expect(stripAnsi(await correr(sh, 'print -r -- "[$x]"'))).toContain('[hola]\r\n')
  })
})

describe('sugerencias en línea: convivencia', () => {
  it('con el archivo de marca, no hay texto tenue y Tab completa', async () => {
    const home = conArchivo()
    const marca = join(home, 'sugerencias-apagadas')
    writeFileSync(marca, '')
    const sh = await abrir(home, { TERMIA_SUGERENCIAS_APAGADAS: marca })
    await correr(sh, 'mkdir z')
    await calma(sh, 0)
    expect(await lineaActual(sh)).toBe('fixture>')
    sh.write('cat archivo-u\t')
    await verLinea(sh, 'fixture> cat archivo-unico.txt')
    expect(stripAnsi(await correr(sh, ''))).toContain('contenido-unico')
  })

  it('la variable del archivo de marca no llega a los programas', async () => {
    const home = makeFixtureHome()
    const sh = await abrir(home, { TERMIA_SUGERENCIAS_APAGADAS: join(home, 'no-existe') })
    const out = await correr(sh, 'env | grep -c TERMIA_SUGERENCIAS || true')
    expect(stripAnsi(out)).toContain('\r\n0\r\n')
  })

  it('sin sugerencia, Tab llama al widget que el usuario ató en su .zshrc', async () => {
    const home = makeFixtureHome({
      '.zshrc': "PS1='fixture> '\nmi-tab() { zle -M TAB-PROPIO }\nzle -N mi-tab\nbindkey '^I' mi-tab\n"
    })
    const sh = await abrir(home)
    const m = sh.mark()
    sh.write('ec\t')
    await sh.waitFor(/TAB-PROPIO/, m)
  })

  it('con el modo vi, Tab completa y → acepta', async () => {
    const home = makeFixtureHome({ '.zshrc': "PS1='fixture> '\nbindkey -v\n", 'archivo-unico.txt': 'contenido-unico\n' })
    const sh = await abrir(home)
    sh.write('cat archivo-u\t')
    await verLinea(sh, 'fixture> cat archivo-unico.txt')
    expect(stripAnsi(await correr(sh, ''))).toContain('contenido-unico')
    sh.write('mkdir v\r')
    await verLinea(sh, 'fixture> ⟦cd v⟧')
    sh.write('\x1b[C')
    await verLinea(sh, 'fixture> cd v')
  })

  it.each([
    ['un trap de texto', "trap 'print -r -- TRAP-PROPIO' INT"],
    ['una función TRAPINT', 'TRAPINT() { print -r -- TRAP-PROPIO; return $(( 128 + $1 )) }']
  ])('Ctrl-C conserva %s del usuario', async (_nombre, trap) => {
    const sh = await abrir(makeFixtureHome({ '.zshrc': `PS1='fixture> '\n${trap}\n` }))
    const m = sh.mark()
    sh.write('echo abc\x03')
    await sh.waitFor(/TRAP-PROPIO/, m)
  })

  it('una tecla atada a un texto (bindkey -s) sigue escribiendo ese texto', async () => {
    const sh = await abrir(makeFixtureHome({ '.zshrc': "PS1='fixture> '\nbindkey -s '^I' 'hola'\n" }))
    sh.write('echo \t')
    await verLinea(sh, 'fixture> echo hola')
  })

  it('si ya hay un plugin de sugerencias, las de TermIA no se activan', async () => {
    const home = makeFixtureHome({
      '.zshrc': "PS1='fixture> '\nautosuggest-accept() { : }\nzle -N autosuggest-accept\n"
    })
    const sh = await abrir(home)
    await correr(sh, 'mkdir w')
    await calma(sh, 0)
    expect(await lineaActual(sh)).toBe('fixture>')
  })

  it('lo que se corre en una consola se sugiere en otra desde su siguiente prompt', async () => {
    const home = makeFixtureHome()
    const una = await abrir(home)
    const otra = await abrir(home)
    await correr(una, 'echo desde-otra')
    await correr(otra, '')
    otra.write('echo des')
    await verLinea(otra, 'fixture> echo des⟦de-otra⟧')
  })
})
