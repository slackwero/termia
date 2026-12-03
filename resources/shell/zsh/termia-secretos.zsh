# Secretos del Llavero de macOS para las consolas de TermIA.
#
# `termia-secreto cargar <nombre>` exporta un secreto del Llavero solo en esta
# consola. El valor nunca va como argumento de un programa, nunca se imprime y
# nunca pasa por TermIA: viaja de `security` a esta shell y de aquí a los
# programas que se lancen en ella.
#
# Cada secreto es un ítem de contraseña genérica del llavero de sesión:
#   servicio  termia:<nombre>
#   cuenta    la variable que se exporta (por ejemplo, GITLAB_TOKEN)
#   etiqueta  TermIA: <nombre>
#
# Siempre se usa /usr/bin/security por su ruta absoluta: un `security` puesto
# antes en el PATH de un proyecto no debe recibir los valores.

# Qué cargó TermIA en esta consola: variable → nombre y variable → valor. No se
# exportan, así que ningún programa los hereda. El valor ya está en la memoria
# de la shell por estar exportado; la copia sirve para reponerlo después de
# ocultárselo a un programa y para notar si el usuario lo cambió.
typeset -gA __termia_secretos_nombre __termia_secretos_valor

# Un llavero alternativo, solo para las pruebas. Vale únicamente si se definió
# en esta shell: si llega exportado (heredado del entorno), no se usa.
# Si llegó exportada se deja así, para que `termia-secreto` se niegue. Si no,
# se declara sin exportar aunque el usuario tenga `setopt allexport` (con ese
# modo, `typeset +x nombre=valor` la exporta igual: por eso van en dos pasos).
if [[ ${(t)__termia_llavero-} != *export* ]]; then
  typeset -g __termia_llavero=${__termia_llavero-}
  typeset +x __termia_llavero
fi

# Llama a security con el llavero alternativo, si hay uno, como último argumento.
__termia_security() {
  emulate -L zsh
  setopt no_xtrace
  if [[ -n ${__termia_llavero-} ]]; then
    /usr/bin/security "$@" "$__termia_llavero"
  else
    /usr/bin/security "$@"
  fi
}

__termia_nombre_valido() {
  emulate -L zsh
  setopt no_xtrace
  # =~ deja MATCH, match, mbegin… en la shell del usuario si no son locales.
  local MATCH MBEGIN MEND
  local -a match mbegin mend
  [[ $1 =~ '^[a-z0-9][a-z0-9._-]{0,63}$' ]]
}

# Las variables que cambian cómo funciona la shell o cómo cargan código los
# programas no se pueden cargar desde el Llavero.
__termia_variable_valida() {
  emulate -L zsh
  setopt no_xtrace
  # =~ deja MATCH, match, mbegin… en la shell del usuario si no son locales.
  local MATCH MBEGIN MEND
  local -a match mbegin mend
  [[ $1 =~ '^[A-Z_][A-Z0-9_]{0,63}$' ]] || return 1
  case $1 in
    (PATH|HOME|SHELL|USER|LOGNAME|TMPDIR|PWD|OLDPWD|IFS|TERM|LANG|ZDOTDIR|HISTFILE|HISTSIZE|SAVEHIST|FPATH|CDPATH|MANPATH|SHLVL|TERMINFO|PS1|PS2|PS3|PS4|PROMPT*|LC_*|ZSH_*)
      return 1 ;;
    (DYLD_*|LD_*|BASH_ENV|ENV|NODE_OPTIONS|NODE_PATH|PYTHONPATH|PYTHONSTARTUP|PYTHONHOME|PERL5LIB|PERL5OPT|PERLLIB|RUBYOPT|RUBYLIB|JAVA_TOOL_OPTIONS|_JAVA_OPTIONS)
      return 1 ;;
    (GIT_SSH|GIT_SSH_COMMAND|GIT_EXEC_PATH|GIT_PROXY_COMMAND|GIT_ASKPASS|SSH_ASKPASS|GIT_CONFIG_*|EDITOR|VISUAL|PAGER|LESSOPEN|LESSCLOSE)
      return 1 ;;
    (TERMIA_*|ELECTRON_*|CLAUDE*)
      return 1 ;;
    # Las que usa la propia shell: HOST viaja en OSC 7 a la interfaz, REPLY y
    # MATCH las pisan las funciones de TermIA, y RPROMPT o SPROMPT se ejecutan
    # con prompt_subst.
    (HOST|HOSTNAME|REPLY|MATCH|MBEGIN|MEND|RPROMPT*|RPS*|SPROMPT|TMOUT|FCEDIT|NULLCMD|READNULLCMD|HISTCHARS|MODULE_PATH|KEYTIMEOUT|LISTMAX|WORDCHARS|POSTEDIT|ZLE_*)
      return 1 ;;
  esac
  # Ni las especiales, de solo lectura, numéricas o arreglos: zsh evalúa el
  # valor de una entera como aritmética y su error muestra un trozo en pantalla.
  [[ ${(tP)1} == *(special|readonly|integer|float|array|association|tied)* ]] && return 1
  return 0
}

__termia_secreto_ayuda() {
  emulate -L zsh
  setopt no_xtrace
  print -r -- 'Uso:'
  print -r -- '  termia-secreto guardar <nombre> <VARIABLE>   guarda un secreto en el Llavero (security te pide el valor)'
  print -r -- '  termia-secreto cargar <nombre>…              lo exporta en esta consola'
  print -r -- '  termia-secreto descargar [<nombre>…]         lo quita de esta consola (sin nombres, todos)'
  print -r -- '  termia-secreto lista                         lista los secretos de TermIA del Llavero'
  print -r -- '  termia-secreto borrar <nombre>               lo borra del Llavero'
}

__termia_nombre_invalido() {
  emulate -L zsh
  setopt no_xtrace
  print -ru2 -- "«$1» no es un nombre válido: usa minúsculas, dígitos, «.», «-» y «_», y empieza con una letra o un dígito."
}

__termia_variable_invalida() {
  emulate -L zsh
  setopt no_xtrace
  print -ru2 -- "$1 no es una variable que TermIA pueda cargar."
}

# Lee la cuenta (la variable) de un ítem, sin tocar su valor y sin pedir
# permiso. Deja la cuenta en REPLY. Devuelve el código de security: 44 si el
# ítem no existe.
__termia_cuenta_de() {
  emulate -L zsh
  setopt no_xtrace
  local attrs linea codigo
  REPLY=
  attrs=$(__termia_security find-generic-password -s "termia:$1" 2>/dev/null)
  codigo=$?
  (( codigo == 0 )) || return $codigo
  for linea in ${(f)attrs}; do
    if [[ $linea == *'"acct"<blob>="'*'"' ]]; then
      REPLY=${linea#*\"acct\"<blob>=\"}
      REPLY=${REPLY%\"}
      break
    fi
  done
  return 0
}

# Todas las cuentas de los ítems «termia:<nombre>», ordenadas, en el arreglo
# reply. Un ítem hecho a mano puede repetir el servicio con otra cuenta.
# dump-keychain lista atributos sin descifrar valores, así que no pide permiso.
__termia_cuentas_de() {
  emulate -L zsh
  setopt no_xtrace
  local salida linea cuenta servicio codigo
  reply=()
  salida=$(__termia_security dump-keychain 2>/dev/null)
  codigo=$?
  (( codigo == 0 )) || return $codigo
  cuenta= servicio=
  for linea in ${(f)salida} 'keychain:'; do
    if [[ $linea == keychain:* ]]; then
      [[ $servicio == "termia:$1" ]] && reply+=($cuenta)
      cuenta= servicio=
    elif [[ $linea == *'"acct"<blob>="'*'"' ]]; then
      cuenta=${linea#*\"acct\"<blob>=\"}
      cuenta=${cuenta%\"}
    elif [[ $linea == *'"svce"<blob>="'*'"' ]]; then
      servicio=${linea#*\"svce\"<blob>=\"}
      servicio=${servicio%\"}
    fi
  done
  reply=(${(ou)reply})
  return 0
}

__termia_error_llavero() {
  emulate -L zsh
  setopt no_xtrace
  print -ru2 -- "No pude leer «$1» del Llavero (security salió con $2). ¿Está bloqueado o negaste el permiso?"
}

__termia_secreto_cargar_uno() {
  emulate -L zsh
  setopt no_xtrace
  local nombre=$1 cuenta linea valor hex esc par codigo i
  if ! __termia_nombre_valido "$nombre"; then
    __termia_nombre_invalido "$nombre"
    return 1
  fi
  __termia_cuenta_de "$nombre"
  codigo=$?
  if (( codigo == 44 )); then
    print -ru2 -- "No encontré el secreto «$nombre» en el Llavero. Guárdalo con: termia-secreto guardar $nombre VARIABLE"
    return 1
  elif (( codigo != 0 )); then
    __termia_error_llavero "$nombre" "$codigo"
    return 1
  fi
  cuenta=$REPLY
  # Con dos ítems del mismo nombre no se sabe cuál quiere el usuario.
  if __termia_cuentas_de "$nombre" && (( ${#reply} > 1 )); then
    print -ru2 -- "Hay más de un ítem «$nombre» en el Llavero (cuentas: ${(j:, :)reply}). Bórralos con: termia-secreto borrar $nombre"
    return 1
  fi
  if ! __termia_variable_valida "$cuenta"; then
    print -ru2 -- "La cuenta de «$nombre» es «$cuenta», que no es una variable que TermIA pueda cargar."
    return 1
  fi

  # La interfaz ignora la marca 633;S con más de 32 entradas: sin este tope, la
  # llave de la pestaña dejaría de actualizarse sin avisar.
  if [[ -z ${__termia_secretos_nombre[$cuenta]-} ]] && (( ${#__termia_secretos_nombre} >= 32 )); then
    print -ru2 -- 'Ya hay 32 secretos cargados en esta consola, el máximo. Descarga alguno con: termia-secreto descargar <nombre>'
    return 1
  fi

  # -g deja el valor en la salida de error: entre comillas si es texto simple,
  # o en hexadecimal (0x…) si tiene cualquier otro carácter. -w no sirve: usa
  # hexadecimal sin avisar, y no se distingue de un token que ya lo es.
  linea=$(__termia_security find-generic-password -a "$cuenta" -s "termia:$nombre" -g 2>&1 >/dev/null)
  codigo=$?
  if (( codigo != 0 )); then
    __termia_error_llavero "$nombre" "$codigo"
    return 1
  fi
  case $linea in
    ('password: 0x'*)
      hex=${linea#password: 0x}
      hex=${hex%%[[:space:]]*}
      if [[ -z $hex || $hex == *[^0-9A-Fa-f]* ]] || (( ${#hex} % 2 )); then
        print -ru2 -- "No entendí el valor de «$nombre» que entregó security."
        return 1
      fi
      esc=
      for (( i = 1; i < ${#hex}; i += 2 )); do
        par=${hex[i,i+1]}
        if [[ $par == 00 ]]; then
          print -ru2 -- "El valor de «$nombre» tiene un byte nulo y no cabe en una variable de entorno."
          return 1
        fi
        esc+="\\x$par"
      done
      builtin printf -v valor '%b' "$esc"
      ;;
    ('password: "'*'"')
      valor=${linea#password: \"}
      valor=${valor%\"}
      ;;
    (*)
      valor=
      ;;
  esac
  if [[ -z $valor ]]; then
    print -ru2 -- "«$nombre» está vacío en el Llavero."
    return 1
  fi

  if [[ -z ${__termia_secretos_nombre[$cuenta]-} && -n ${(P)cuenta-} ]]; then
    print -r -- "$cuenta ya tenía un valor; lo reemplacé. Al descargar quedará sin valor."
  fi
  builtin export -- "$cuenta=$valor"
  __termia_secretos_nombre[$cuenta]=$nombre
  __termia_secretos_valor[$cuenta]=$valor
  print -r -- "Cargué $cuenta ($nombre) en esta consola."
}

# Quita una variable de la consola y deja de seguirla.
__termia_secreto_quitar() {
  emulate -L zsh
  setopt no_xtrace
  local variable=$1 nombre=${__termia_secretos_nombre[$1]-}
  builtin unset -- "$variable"
  builtin unset "__termia_secretos_nombre[$variable]" "__termia_secretos_valor[$variable]"
  print -r -- "Descargué $variable ($nombre)."
}

__termia_secreto_descargar() {
  emulate -L zsh
  setopt no_xtrace
  local nombre variable encontrada ret=0
  if (( $# == 0 )); then
    if (( ${#__termia_secretos_nombre} == 0 )); then
      print -r -- 'No hay secretos cargados en esta consola.'
      return 0
    fi
    for variable in ${(ok)__termia_secretos_nombre}; do
      __termia_secreto_quitar "$variable"
    done
    return 0
  fi
  for nombre; do
    if ! __termia_nombre_valido "$nombre"; then
      __termia_nombre_invalido "$nombre"
      ret=1
      continue
    fi
    encontrada=
    for variable in ${(k)__termia_secretos_nombre}; do
      [[ ${__termia_secretos_nombre[$variable]} == "$nombre" ]] && encontrada=$variable
    done
    if [[ -z $encontrada ]]; then
      print -ru2 -- "«$nombre» no está cargado en esta consola."
      ret=1
    else
      __termia_secreto_quitar "$encontrada"
    fi
  done
  return $ret
}

# Lista los secretos de TermIA del Llavero. dump-keychain lista atributos sin
# descifrar valores, así que no pide permiso.
__termia_secreto_lista() {
  emulate -L zsh
  setopt no_xtrace
  local salida linea cuenta servicio nombre codigo
  local -a filas
  salida=$(__termia_security dump-keychain 2>/dev/null)
  codigo=$?
  if (( codigo != 0 )); then
    print -ru2 -- "No pude leer el Llavero (security salió con $codigo)."
    return 1
  fi
  # Cada ítem empieza con una línea «keychain:»; su cuenta y su servicio
  # pueden venir en cualquier orden.
  __termia_lista_fila() {
    [[ $servicio == termia:* ]] || return 0
    nombre=${servicio#termia:}
    __termia_nombre_valido "$nombre" || return 0
    if [[ -n $cuenta && ${__termia_secretos_nombre[$cuenta]-} == "$nombre" ]]; then
      filas+=("$nombre → $cuenta (cargado)")
    else
      filas+=("$nombre → $cuenta")
    fi
  }
  cuenta= servicio=
  for linea in ${(f)salida}; do
    if [[ $linea == keychain:* ]]; then
      __termia_lista_fila
      cuenta= servicio=
    elif [[ $linea == *'"acct"<blob>="'*'"' ]]; then
      cuenta=${linea#*\"acct\"<blob>=\"}
      cuenta=${cuenta%\"}
    elif [[ $linea == *'"svce"<blob>="'*'"' ]]; then
      servicio=${linea#*\"svce\"<blob>=\"}
      servicio=${servicio%\"}
    fi
  done
  __termia_lista_fila
  unfunction __termia_lista_fila
  if (( ${#filas} == 0 )); then
    print -r -- 'No hay secretos de TermIA en el Llavero. Guarda uno con: termia-secreto guardar <nombre> <VARIABLE>'
    return 0
  fi
  print -rl -- ${(o)filas}
}

__termia_secreto_borrar() {
  emulate -L zsh
  setopt no_xtrace
  local nombre=$1 respuesta variable codigo cuenta
  if ! __termia_nombre_valido "$nombre"; then
    __termia_nombre_invalido "$nombre"
    return 1
  fi
  __termia_cuenta_de "$nombre"
  codigo=$?
  if (( codigo == 44 )); then
    print -ru2 -- "No encontré el secreto «$nombre» en el Llavero."
    return 1
  elif (( codigo != 0 )); then
    __termia_error_llavero "$nombre" "$codigo"
    return 1
  fi
  cuenta=$REPLY
  print -rn -- "¿Borrar «$nombre» del Llavero? [s/N] "
  respuesta=
  builtin read -k 1 respuesta
  print
  if [[ $respuesta != [sS] ]]; then
    print -r -- 'No borré nada.'
    return 1
  fi
  # Cada ítem se borra por su cuenta: sin -a, security borra solo uno.
  if ! __termia_cuentas_de "$nombre" || (( ${#reply} == 0 )); then
    reply=($cuenta)
  fi
  for cuenta in $reply; do
    if ! __termia_security delete-generic-password -a "$cuenta" -s "termia:$nombre" >/dev/null 2>&1; then
      print -ru2 -- "No pude borrar «$nombre» del Llavero."
      return 1
    fi
  done
  print -r -- "Borré «$nombre» del Llavero."
  for variable in ${(k)__termia_secretos_nombre}; do
    [[ ${__termia_secretos_nombre[$variable]} == "$nombre" ]] && __termia_secreto_quitar "$variable"
  done
  return 0
}

__termia_secreto_guardar() {
  emulate -L zsh
  setopt no_xtrace
  local nombre=${1-} variable=${2-} codigo
  if (( $# > 2 )); then
    print -ru2 -- 'El valor no va en la línea de comandos: security te lo pedirá.'
    return 1
  fi
  if (( $# < 2 )); then
    print -ru2 -- 'Uso: termia-secreto guardar <nombre> <VARIABLE>'
    return 1
  fi
  if ! __termia_nombre_valido "$nombre"; then
    __termia_nombre_invalido "$nombre"
    return 1
  fi
  if ! __termia_variable_valida "$variable"; then
    __termia_variable_invalida "$variable"
    return 1
  fi
  __termia_cuenta_de "$nombre"
  codigo=$?
  if (( codigo == 0 )); then
    if [[ $REPLY != "$variable" ]]; then
      print -ru2 -- "«$nombre» ya existe para $REPLY. Bórralo primero con: termia-secreto borrar $nombre"
      return 1
    fi
    print -r -- "«$nombre» ya existe para $variable; lo voy a reemplazar."
  elif (( codigo != 44 )); then
    __termia_error_llavero "$nombre" "$codigo"
    return 1
  fi
  # Con -w al final, security pide el valor sin eco; así no admite un llavero
  # como argumento, y guardar siempre usa el de sesión.
  if [[ -n ${__termia_llavero-} ]]; then
    print -ru2 -- 'guardar no admite un llavero alternativo.'
    return 1
  fi
  if ! /usr/bin/security add-generic-password -a "$variable" -s "termia:$nombre" -l "TermIA: $nombre" -U -w; then
    print -ru2 -- 'No guardé nada.'
    return 1
  fi
  print -r -- "Guardé «$nombre» para $variable. Cárgalo en una consola con: termia-secreto cargar $nombre"
}

termia-secreto() {
  emulate -L zsh
  setopt no_xtrace
  local sub=${1-ayuda} n ret=0
  (( $# )) && shift
  case $sub in
    (ayuda|-h|--help)
      __termia_secreto_ayuda
      return 0 ;;
  esac
  if [[ ${(t)__termia_llavero-} == *export* ]]; then
    print -ru2 -- 'TermIA: __termia_llavero viene exportada y no se usa. Quítala con: unset __termia_llavero'
    return 1
  fi
  case $sub in
    (guardar)
      __termia_secreto_guardar "$@" ;;
    (cargar)
      if (( $# == 0 )); then
        print -ru2 -- 'Uso: termia-secreto cargar <nombre>…'
        return 1
      fi
      for n; do
        __termia_secreto_cargar_uno "$n" || ret=1
      done
      return $ret ;;
    (descargar)
      __termia_secreto_descargar "$@" ;;
    (lista)
      __termia_secreto_lista ;;
    (borrar)
      if (( $# != 1 )); then
        print -ru2 -- 'Uso: termia-secreto borrar <nombre>'
        return 1
      fi
      __termia_secreto_borrar "$1" ;;
    (*)
      print -ru2 -- "termia-secreto: no conozco «$sub»."
      __termia_secreto_ayuda >&2
      return 2 ;;
  esac
}

# ── Historial sin secretos ──────────────────────────────────────────────────
#
# Una línea con pinta de secreto no se escribe en el archivo de historial. El
# hook devuelve 1, no 2: con 2 la línea queda en la lista interna y zsh la
# escribe igual cuando guarda el historial completo (fc -W, o al salir sin
# inc_append_history ni share_history). La línea se ejecuta igual.

# Un filtro rápido, sin distinguir mayúsculas: una línea sin ninguna de estas
# palabras no puede coincidir con las reglas de __termia_parece_secreto, que
# cuestan mucho más. Importa al aprender el historial, que pasa miles de líneas
# por el detector. Una regla nueva abajo necesita su palabra aquí. Va sin
# exportar aunque el usuario tenga setopt allexport (ver __termia_llavero).
typeset -g __termia_secreto_prefiltro='(#i)*(gl(pat|dt|rt|ptt|ft|cbt|oas|soat)-|gh?_|github_pat_|sk-ant-|sk-proj-|xox?-|akia|asia|npm_|hf_|aiza|bearer|token|secret|passw|apikey|api[_-]key|termia-secreto)*'
typeset +x __termia_secreto_prefiltro

# ¿La línea parece tener un secreto? Un prefijo de token conocido, o una
# asignación a una variable con nombre de secreto y un valor literal (no vacío
# y sin empezar con $, ni siquiera tras una comilla).
__termia_parece_secreto() {
  emulate -L zsh
  setopt no_xtrace no_case_match extended_glob
  [[ $1 == ${~__termia_secreto_prefiltro} ]] || return 1
  # =~ deja MATCH, match, mbegin… en la shell del usuario si no son locales.
  local MATCH MBEGIN MEND
  local -a match mbegin mend
  local prefijos='(glpat|gldt|glrt|glptt|glft|glcbt|gloas|glsoat)-[A-Za-z0-9_-]|(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]|github_pat_[A-Za-z0-9]|sk-ant-[A-Za-z0-9]|sk-proj-[A-Za-z0-9]|xox[abpr]-[A-Za-z0-9]|AKIA[A-Z0-9]{16}'
  # Estos prefijos son más cortos y chocan con nombres comunes (HF_HOME,
  # npm_config_…), así que piden un borde antes y la longitud de un token real.
  local prefijos_acotados='(^|[^A-Za-z0-9_])(ASIA[A-Z0-9]{16}|npm_[A-Za-z0-9]{30,}|hf_[A-Za-z0-9]{30,}|AIza[A-Za-z0-9_-]{30,})'
  # Cabeceras con el valor literal: «Bearer <token>» y «PRIVATE-TOKEN: <token>».
  local cabecera='(^|[^A-Za-z0-9_])(Bearer[[:space:]]+[A-Za-z0-9._~+/=-]{8,}|PRIVATE-TOKEN:[[:space:]]*[A-Za-z0-9._~+/=-])'
  # Una variable cuyo nombre trae TOKEN, SECRET… como palabra completa (entre
  # «_» o «-»): GITLAB_TOKEN y AWS_SECRET_ACCESS_KEY sí; MAX_TOKENS y
  # tokenizer no. También con += y con el valor pegado a --opción=.
  local asignacion="(^|[^A-Za-z0-9_])([A-Za-z0-9]+[_-])*(TOKEN|SECRET|PASSWORD|PASSWD|APIKEY|API[_-]KEY)([_-][A-Za-z0-9]+)*\\+?=([^\$\"'[:space:]]|[\"'][^\$\"'])"
  local -a palabras
  # `termia-secreto guardar` se niega a recibir el valor como argumento, pero
  # la línea ya entró al historial: es el error más probable con el comando.
  palabras=(${${(z)1}:#\;})
  if [[ ${palabras[1]-} == termia-secreto && ${palabras[2]-} == guardar ]] && (( ${#palabras} > 4 )); then
    return 0
  fi
  [[ $1 =~ $prefijos || $1 =~ $prefijos_acotados || $1 =~ $cabecera || $1 =~ $asignacion ]]
}

__termia_historial() {
  emulate -L zsh
  setopt no_xtrace
  if __termia_parece_secreto "$1"; then
    print -ru2 -- 'TermIA: esta línea no se guardó en el historial porque parece tener un secreto. Para la próxima: termia-secreto guardar.'
    return 1
  fi
  return 0
}

typeset -ga zshaddhistory_functions
zshaddhistory_functions+=(__termia_historial)

# ── En cada prompt ──────────────────────────────────────────────────────────
#
# __termia_precmd la llama después de 133;D. Repone lo que se le haya ocultado
# al último comando, deja de seguir lo que el usuario borró o cambió a mano y le
# avisa a TermIA qué hay cargado: OSC 633;S;<VAR>=<nombre>,…;<nonce>. La marca
# lleva solo nombres, nunca valores.
__termia_secretos_precmd() {
  emulate -L zsh
  setopt no_xtrace
  local variable
  local -a lista
  if [[ -n $__termia_secretos_ocultos ]]; then
    for variable in ${(k)__termia_secretos_nombre}; do
      builtin export -- "$variable=${__termia_secretos_valor[$variable]}"
    done
    __termia_secretos_ocultos=
  fi
  for variable in ${(k)__termia_secretos_nombre}; do
    if [[ ${(tP)variable} != *export* || ${(P)variable} != "${__termia_secretos_valor[$variable]}" ]]; then
      builtin unset "__termia_secretos_nombre[$variable]" "__termia_secretos_valor[$variable]"
    fi
  done
  for variable in ${(ok)__termia_secretos_nombre}; do
    lista+=("$variable=${__termia_secretos_nombre[$variable]}")
  done
  __termia_osc "633;S;${(j:,:)lista};$__termia_nonce"
}

# ── Claude Code corre sin secretos ──────────────────────────────────────────
#
# Si se lanza un programa de `termia_sin_secretos` (por defecto, claude), el
# preexec de TermIA le quita las variables cargadas antes de que arranque y el
# precmd siguiente las repone. Es una protección de buena fe: no ve un claude
# que lance un script o una función.

(( ${+termia_sin_secretos} )) || typeset -ga termia_sin_secretos=(claude)
typeset -g __termia_secretos_ocultos=

# ¿El texto del comando (con los alias ya expandidos) lanza un programa de la
# lista? Revisa cada palabra en posición de comando, saltando asignaciones y
# palabras que solo anteponen algo. Deja el nombre del programa en REPLY.
__termia_lanza_protegido() {
  emulate -L zsh
  setopt no_xtrace
  # =~ deja MATCH, match, mbegin… en la shell del usuario si no son locales.
  local MATCH MBEGIN MEND
  local -a match mbegin mend
  local palabra limpia programa interior abre buscando=1 previa=0 consume=0 duracion=0
  local -a palabras
  REPLY=
  (( ${#termia_sin_secretos} )) || return 1
  palabras=(${(z)1})
  for palabra in $palabras; do
    # $(…), `…`, <(…), >(…) y =(…) corren comandos desde cualquier posición,
    # también dentro de una asignación o de un argumento entre comillas: se
    # analiza lo de adentro. Un falso positivo solo deja la línea sin secretos.
    for abre in '$(' '`' '<(' '>(' '=('; do
      [[ $palabra == *"$abre"* ]] || continue
      interior=${palabra#*"$abre"}
      while [[ $interior == *[\)\`\"\'] ]]; do
        interior=${interior%?}
      done
      if [[ -n $interior ]] && __termia_lanza_protegido "$interior"; then
        return 0
      fi
    done
    case $palabra in
      ('|'|'|&'|'||'|'&&'|';'|';;'|'&'|'&|'|'&!'|$'\n'|'('|')'|'{'|'}'|'!'|if|then|else|elif|do|while|until|time|coproc)
        buscando=1 previa=0 consume=0 duracion=0
        continue ;;
    esac
    (( buscando )) || continue
    if (( consume )); then
      consume=0
      continue
    fi
    limpia=${(Q)palabra}
    # Asignaciones que van antes del comando: X=1 claude.
    if [[ $limpia =~ '^[A-Za-z_][A-Za-z0-9_]*(\[[^]]*\])?\+?=' ]]; then
      continue
    fi
    # Palabras que solo anteponen algo (también por ruta, como /usr/bin/env),
    # y las opciones que van tras ellas.
    case ${limpia:t} in
      (command|builtin|exec|noglob|nocorrect|nohup|env|nice|caffeinate|xargs|npx|bunx|pnpx)
        previa=1
        continue ;;
      (timeout)
        previa=1 duracion=1
        continue ;;
    esac
    if (( previa )) && [[ $limpia == -* ]]; then
      [[ $limpia == (-u|-P|-S|-C|-a|-n|-I|-L|-s|-E|-J|-k) ]] && consume=1
      continue
    fi
    # timeout 60 claude: la duración va antes del comando.
    if (( duracion )); then
      duracion=0
      continue
    fi
    buscando=0 previa=0
    # npx @anthropic-ai/claude-code@latest cuenta como claude.
    programa=${${limpia:t}%%@*}
    [[ $programa == claude-code ]] && programa=claude
    if (( ${termia_sin_secretos[(Ie)$programa]} )); then
      REPLY=$programa
      return 0
    fi
  done
  return 1
}

# __termia_preexec la llama con el texto completo del comando.
__termia_secretos_preexec() {
  emulate -L zsh
  setopt no_xtrace
  local variable
  (( ${#__termia_secretos_nombre} )) || return 0
  __termia_lanza_protegido "$1" || return 0
  for variable in ${(k)__termia_secretos_nombre}; do
    builtin unset -- "$variable"
  done
  __termia_secretos_ocultos=1
  print -ru2 -- "TermIA: $REPLY corre sin tus secretos (${(j:, :)${(ok)__termia_secretos_nombre}})."
}
