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

// Escribe un archivo de historial con el propio zsh, en su formato: las eñes y
// tildes mayúsculas van «metafied» y los saltos de línea, con \ al final. Una
// zsh no interactiva no guarda historial: por eso -i.
function escribirHistorial(archivo: string, lineas: string[]): void {
  execFileSync(
    'zsh',
    ['-f', '-i', '-c', 'HISTSIZE=100000; SAVEHIST=100000; for l in "$@"; do print -s -- "$l"; done; fc -W "$0"', archivo, ...lineas],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { HOME: tempHome(), PATH: '/usr/bin:/bin', LANG: 'es_CL.UTF-8' } }
  )
}

describe('el motor de las sugerencias: el archivo de historial', () => {
  it('lee las eñes y tildes que escribió zsh, también las mayúsculas', () => {
    const home = tempHome()
    escribirHistorial(join(home, 'h'), ['mkdir año', 'cd año', 'mkdir MÁS', 'cd MÁS', 'echo ÑANDÚ'])
    const out = sug(`HISTFILE=${home}/h; __termia_sug_leer_historial; s 'mkdir ñandú' 0; p 'echo Ñ'`, home)
    expect(out.split('\n')).toEqual(['[cd ñandú]', '[echo ÑANDÚ]'])
  })

  it('la última entrada del archivo también se lee', () => {
    const out = sug(`print -rl -- 'cd x' 'ls -la' > ~/h; HISTFILE=~/h; __termia_sug_leer_historial; p 'ls'`)
    expect(out).toBe('[ls -la]')
  })

  it('una entrada de varias líneas en el medio no se aprende, y la que la sigue sí', () => {
    const home = tempHome()
    escribirHistorial(join(home, 'h'), ['echo uno', 'for i in 1 2\ndo echo $i\ndone', 'ls -la'])
    const out = sug(`HISTFILE=${home}/h; __termia_sug_leer_historial; print -rl -- $__termia_sug_lineas`, home)
    expect(out.split('\n')).toEqual(['echo uno', 'ls -la'])
  })

  it('lee solo lo nuevo: un par que ya estaba suma una vez, no dos', () => {
    const out = sug(`
      print -rl -- 'git add .' 'git commit -m x' > ~/h; HISTFILE=~/h
      __termia_sug_leer_historial
      s 'git add .' 0
      print -rl -- 'git add .' 'git commit -m x' >> ~/h
      __termia_sug_leer_historial
      s 'git add .' 0
      print -r -- "lineas=\${#__termia_sug_lineas} cuenta=\${__termia_sug_par_mejor_n[git add .]}"
    `)
    expect(out.split('\n')).toEqual(['[]', '[git commit -m x]', 'lineas=4 cuenta=2'])
  })

  it('un archivo recortado se vuelve a aprender desde cero', () => {
    const out = sug(`
      print -rl -- 'ls -la' 'git status' 'mkdir uno' 'cd uno' > ~/h; HISTFILE=~/h
      __termia_sug_leer_historial
      print -rl -- 'pwd' 'whoami' > ~/h
      __termia_sug_leer_historial
      print -r -- "lineas=\${#__termia_sug_lineas}"; p 'ls'
    `)
    expect(out.split('\n')).toEqual(['lineas=2', '[]'])
  })

  it('un archivo reescrito con otra entrada donde estaba la última se vuelve a aprender desde cero', () => {
    const out = sug(`
      print -rl -- 'ls -la' 'git status' 'mkdir uno' 'cd uno' > ~/h; HISTFILE=~/h
      __termia_sug_leer_historial
      print -rl -- 'ls -la' 'git status' 'mkdir uno' 'cd otro' 'echo fin' > ~/h
      __termia_sug_leer_historial
      print -r -- "lineas=\${#__termia_sug_lineas}"
    `)
    expect(out).toBe('lineas=5')
  })

  it('si el archivo no cambió de tamaño ni de fecha, no se vuelve a leer', () => {
    // Se reescribe con el mismo tamaño y se le devuelve la fecha: si se leyera,
    // cambiaría la plantilla aprendida.
    const out = sug(`
      print -rl -- 'touch uno' 'vim uno' 'touch dos' 'vim dos' > ~/h; HISTFILE=~/h
      __termia_sug_leer_historial
      zmodload -F zsh/stat b:zstat; zmodload -F zsh/datetime b:strftime
      zstat -A m +mtime -- ~/h
      print -rl -- 'touch uno' 'cat uno' 'touch dos' 'cat dos' > ~/h
      touch -t $(strftime '%Y%m%d%H%M.%S' $m[1]) ~/h
      __termia_sug_leer_historial
      s 'touch tres' 0
    `)
    expect(out).toBe('[vim tres]')
  })

  it('no cambia el historial de la consola ni el archivo', () => {
    const out = sug(`
      print -rl -- 'ls -la' 'pwd' > ~/h
      HISTSIZE=100; print -s 'propia uno'; print -s 'propia dos'
      antes="\${(kv)history} \$HISTSIZE \$SAVEHIST"; c1=$(cksum < ~/h)
      HISTFILE=~/h; __termia_sug_leer_historial
      [[ "\${(kv)history} \$HISTSIZE \$SAVEHIST" == "$antes" ]] && print -r -- 'consola igual'
      [[ $(cksum < ~/h) == "$c1" ]] && print -r -- 'archivo igual'
      print -r -- "\${#__termia_sug_lineas} \${HISTFILE:t} \${#history}"
    `)
    expect(out.split('\n')).toEqual(['consola igual', 'archivo igual', '2 h 1'])
  })

  it('sin $HISTFILE, vacío o inexistente, no falla ni aprende', () => {
    const out = sug(`
      unset HISTFILE; __termia_sug_leer_historial; print -r -- "a=$? \${#__termia_sug_lineas}"
      HISTFILE=''; __termia_sug_leer_historial; print -r -- "b=$? \${#__termia_sug_lineas}"
      HISTFILE=~/no/existe; __termia_sug_leer_historial 2>&1; print -r -- "c=$? \${#__termia_sug_lineas}"
    `)
    expect(out.split('\n')).toEqual(['a=0 0', 'b=0 0', 'c=0 0'])
  })

  // Comandos variados, como los de un historial real: 1 de cada 20 menciona un
  // token, así que pasa por el detector completo.
  const generar = (n: number): string => `
    for (( i = 1; i <= ${n / 20}; i++ )); do
      print -rl -- 'git add .' "git commit -m \\"cambio $i en el módulo\\"" "mkdir carpeta$i" "cd carpeta$i" \\
        "npm run test -- --watch=false src/archivo$i.ts" "ls -la src/carpeta$i" 'git status' "vim src/archivo$i.ts" \\
        "docker compose up -d servicio$i" 'git push' "grep -rn 'función$i' src" "cat notas$i.md" 'pwd' \\
        "curl -s https://api.example.com/v1/items/$i" "brew install paquete$i" "python3 script$i.py --modo rápido" \\
        "kubectl get pods -n espacio$i" 'clear' "grep -c token logs/app$i.log" "ssh servidor$i"
    done > ~/h
    HISTFILE=~/h; zmodload zsh/datetime
    t0=$EPOCHREALTIME; __termia_sug_leer_historial; t1=$EPOCHREALTIME
    print -r -- "\${#__termia_sug_lineas} $(( (t1 - t0) * 1000 ))"
  `

  it('aprender 2000 líneas tarda menos de 100 ms', () => {
    const [lineas, ms] = sug(generar(2000)).split(' ').map(Number)
    expect(lineas).toBe(2000)
    expect(ms).toBeLessThan(100)
  })

  it('una consola que sigue aprendiendo se queda con las 5000 líneas más nuevas', () => {
    const out = sug(`
      for (( i = 1; i <= 4990; i++ )); do print -r -- "echo $i"; done > ~/h; HISTFILE=~/h
      __termia_sug_leer_historial
      for (( i = 4991; i <= 5020; i++ )); do print -r -- "echo $i"; done >> ~/h
      __termia_sug_leer_historial
      print -r -- "\${#__termia_sug_lineas} \${__termia_sug_lineas[1]} \${__termia_sug_lineas[-1]}"
    `)
    expect(out).toBe('5000 echo 21 echo 5020')
  })

  it('de un historial enorme aprende solo las últimas 5000 entradas, en menos de 250 ms', () => {
    const [lineas, ms] = sug(generar(20000)).split(' ').map(Number)
    expect(lineas).toBe(5000)
    expect(ms).toBeLessThan(250)
  })
})

describe('el motor de las sugerencias: el historial se escribe al momento', () => {
  const opciones = (antes: string): string[] =>
    execFileSync(
      'zsh',
      ['-f', '-i', '-c', `${antes}; source '${HOOKS_FILE}'; for o in inc_append_history share_history; do [[ -o $o ]] && print si || print no; done`],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { HOME: tempHome(), PATH: '/usr/bin:/bin', LANG: 'es_CL.UTF-8' } }
    )
      .trim()
      .split('\n')

  it('una consola activa inc_append_history y nunca share_history', () => {
    expect(opciones('true')).toEqual(['si', 'no'])
  })

  it('si el usuario ya usa share_history, no se le suma inc_append_history', () => {
    expect(opciones('setopt share_history')).toEqual(['no', 'si'])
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
