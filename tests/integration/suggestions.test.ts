import { execFileSync } from 'node:child_process'
import { mkdtempSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { HOOKS_FILE } from './helpers'

// El motor de las sugerencias en línea (termia-sugerencias.zsh), en una zsh
// real sin interfaz: solo las funciones, sin dibujo ni teclas.

function tempHome(): string {
  return realpathSync(mkdtempSync(join(tmpdir(), 'termia-sug-')))
}

// Corre `script` después de cargar la integración y devuelve lo que imprime.
// `a <línea>` aprende una entrada; `s <comando> <código>` y `p <prefijo>`
// imprimen lo que sugiere el motor, entre corchetes. `antes` corre antes de
// cargar la integración (por ejemplo, las opciones del usuario).
function sug(script: string, home = tempHome(), antes = ''): string {
  const prelude = [
    antes,
    `source '${HOOKS_FILE}'`,
    'a() { __termia_sug_aprender "$1" }',
    's() { __termia_sug_siguiente "$1" "$2"; print -r -- "[$REPLY]" }',
    'p() { __termia_sug_para "$1"; print -r -- "[$REPLY]" }'
  ].join('\n')
  return execFileSync('zsh', ['-f', '-c', `${prelude}\n${script}`], {
    encoding: 'utf8',
    env: { HOME: home, PATH: '/usr/bin:/bin', LANG: 'es_CL.UTF-8' }
  }).trim()
}

describe('el motor de las sugerencias: pares aprendidos', () => {
  it('un par literal necesita 2 apariciones; gana el más frecuente y, si empatan, el más reciente', () => {
    const out = sug(`
      a 'git add .'; a 'git commit -m x'; a 'ls'; a 'git add .'; a 'git commit -m x'; a 'git add .'; a 'git commit -m y'
      s 'git add .' 0
      a 'git add .'; a 'git commit -m y'
      s 'git add .' 0
      __termia_sug_reiniciar
      a 'npm install'; a 'npm run dev'
      s 'npm install' 0
    `)
    expect(out.split('\n')).toEqual(['[git commit -m x]', '[git commit -m y]', '[]'])
  })

  it('el par con argumento reusa el argumento nuevo', () => {
    expect(sug(`a 'mkdir uno'; a 'cd uno'; a 'mkdir dos'; a 'cd dos'; s 'mkdir tres' 0`)).toBe('[cd tres]')
  })

  it('el literal le gana a la plantilla, y la plantilla a la regla fija', () => {
    const out = sug(`
      a 'mkdir uno'; a 'ls uno'; a 'mkdir dos'; a 'ls dos'
      s 'mkdir tres' 0
      a 'mkdir tres'; a 'echo listo'; a 'mkdir tres'; a 'echo listo'
      s 'mkdir tres' 0
    `)
    expect(out.split('\n')).toEqual(['[ls tres]', '[echo listo]'])
  })

  it('los argumentos que no dicen nada no forman plantilla', () => {
    expect(sug(`a 'mkdir .'; a 'cd .'; a 'mkdir .'; a 'cd .'; s 'mkdir x' 0`)).toBe('[cd x]')
    expect(sug(`a 'git log -n'; a 'git show -n'; a 'git log -n'; a 'git show -n'; s 'git log -p' 0`)).toBe('[]')
  })

  it('después de un comando que no existe (127) no se sugiere nada', () => {
    expect(sug(`s 'mkdir x' 127`)).toBe('[]')
  })
})

describe('el motor de las sugerencias: reglas fijas', () => {
  const casos: [string, string][] = [
    ['mkdir x', 'cd x'],
    ['mkdir -p a/b', 'cd a/b'],
    ['git clone https://h/o/repo.git', 'cd repo'],
    ['git clone --depth 1 https://h/o/repo', 'cd repo'],
    ['git clone -b main https://h/o/repo.git', 'cd repo'],
    ['git clone https://h/o/repo.git otra', 'cd otra'],
    ['python3 -m venv .venv', 'source .venv/bin/activate'],
    ['python -m venv env', 'source env/bin/activate'],
    ['git switch -c rama', 'git push -u origin rama'],
    ['git checkout -b rama', 'git push -u origin rama'],
    ['ls', '']
  ]
  it.each(casos)('después de «%s» sugiere «%s»', (comando, esperado) => {
    expect(sug(`__termia_sug_regla '${comando}'; print -r -- "[$REPLY]"`)).toBe(`[${esperado}]`)
    expect(sug(`s '${comando}' 0`)).toBe(`[${esperado}]`)
  })
})

describe('el motor de las sugerencias: nunca un secreto', () => {
  const TOKEN = 'glpat-abcdefghijklmnopqrst'

  it('una línea con un secreto no se aprende ni se sugiere después', () => {
    const out = sug(`
      a 'export GITLAB_TOKEN=${TOKEN}'
      print -r -- "lineas=\${#__termia_sug_lineas}"
      s 'export GITLAB_TOKEN=${TOKEN}' 0
      p 'export'
    `)
    expect(out.split('\n')).toEqual(['lineas=0', '[]', '[]'])
  })

  it('una plantilla que llevaría un secreto no se sugiere', () => {
    const out = sug(`a 'echo uno'; a 'curl -H uno'; a 'echo dos'; a 'curl -H dos'; s 'echo ${TOKEN}' 0`)
    expect(out).toBe('[]')
  })

  it('una línea secreta corta la cadena: no hay par a través de ella', () => {
    const out = sug(`
      a 'ls'; a 'export GITLAB_TOKEN=${TOKEN}'; a 'pwd'
      a 'ls'; a 'export GITLAB_TOKEN=${TOKEN}'; a 'pwd'
      s 'ls' 0
    `)
    expect(out).toBe('[]')
  })
})

describe('el motor de las sugerencias: varias líneas', () => {
  it('una entrada de varias líneas no se aprende ni forma par', () => {
    const out = sug(`
      a $'echo a\\necho b'; a 'ls'; a $'echo a\\necho b'; a 'ls'
      print -r -- "lineas=\${#__termia_sug_lineas}"
      s $'echo a\\necho b' 0
    `)
    expect(out.split('\n')).toEqual(['lineas=2', '[]'])
  })
})

describe('el motor de las sugerencias: mientras se escribe', () => {
  it('lo del prompt vacío manda si empieza con lo escrito', () => {
    expect(sug(`a 'cd otra'; __termia_sug_proxima='cd tres'; p 'cd t'`)).toBe('[cd tres]')
  })

  it('si no, la línea más reciente que empieza con lo escrito y es más larga', () => {
    const out = sug(`
      __termia_sug_proxima=''
      a 'ls -la'; a 'ls -l'
      p 'ls'
      p 'ls -l'
      p 'xyz'
    `)
    expect(out.split('\n')).toEqual(['[ls -l]', '[ls -la]', '[]'])
  })

  it('con el prefijo vacío devuelve lo del prompt vacío', () => {
    expect(sug(`__termia_sug_proxima='cd tres'; p ''`)).toBe('[cd tres]')
  })

  it('los caracteres de patrón escritos no se leen como patrón', () => {
    expect(sug(`__termia_sug_proxima=''; a 'ls abc'; p 'ls [a*'; p 'ls ?'`).split('\n')).toEqual(['[]', '[]'])
  })
})

describe('el motor de las sugerencias: la consola queda limpia', () => {
  it('no deja MATCH, match ni mbegin', () => {
    const out = sug(`
      a 'mkdir uno'; a 'cd uno'; s 'mkdir dos' 0 >/dev/null; p 'cd' >/dev/null
      __termia_sug_regla 'git clone https://h/o/r.git'
      print -r -- "M=\${MATCH-nada}|\${match[*]}|\${MBEGIN-nada}|\${mbegin[*]}"
    `)
    expect(out).toBe('M=nada||nada|')
  })

  it('con setopt allexport, nada del motor llega al entorno de los programas', () => {
    const out = sug(
      `
      a 'ls -la'; a 'pwd'
      print -r -- "\${(t)__termia_sug_proxima} \${(t)__termia_sug_anterior}"
      env | grep -c '^__termia_sug' || true
    `,
      tempHome(),
      'setopt allexport'
    )
    expect(out.split('\n')).toEqual(['scalar scalar', '0'])
  })

  it('una línea del historial con $(…) nunca se ejecuta al aprenderla ni al sugerir', () => {
    const home = tempHome()
    const out = sug(
      `
      a 'echo $(touch ${home}/PWNED)'; a 'ls'; a 'echo $(touch ${home}/PWNED)'; a 'ls'
      s 'echo $(touch ${home}/PWNED)' 0
      p 'echo'
      [[ -e ${home}/PWNED ]] && print -r -- ejecutada || print -r -- intacta
    `,
      home
    )
    expect(out.split('\n')).toEqual(['[ls]', `[echo $(touch ${home}/PWNED)]`, 'intacta'])
  })
})
