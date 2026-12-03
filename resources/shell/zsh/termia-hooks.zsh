# Marcas de la integración de shell de TermIA. Cada una termina con el nonce de
# la consola ($__termia_nonce), así una salida ajena no puede imitarlas:
#   OSC 133;A;<nonce>          empieza el prompt
#   OSC 133;C;<nonce>          empieza un comando
#   OSC 133;D;<n>;<nonce>      terminó el comando, con su código de salida
#   OSC 633;E;<línea>;<nonce>  la línea de comando (escape al estilo de VS Code)
#                              (o «[línea oculta]» si parece tener un secreto)
#   OSC 7;file://<host><ruta>  la carpeta actual
#   OSC 633;S;<VAR>=<nombre>,…;<nonce>  los secretos cargados (ver termia-secretos.zsh)
#
# Todo funciona aunque el usuario tenga `setopt nounset`.

typeset -g __termia_ran=
typeset -g __termia_nonce=${__termia_nonce-}
# Con setopt allexport del usuario, el typeset de arriba la exportaría.
typeset +x __termia_nonce
typeset -ga precmd_functions preexec_functions
# El código de salida del último comando, para las sugerencias en línea.
typeset -g __termia_codigo=${__termia_codigo-0}
typeset +x __termia_codigo

__termia_osc() {
  builtin printf '\e]%s\a' "$1"
}

# Codifica una ruta como URL, byte por byte. Deja el resultado en REPLY.
__termia_urlencode() {
  emulate -L zsh
  setopt nomultibyte
  local s=$1 c hex i
  REPLY=
  for (( i = 1; i <= ${#s}; i++ )); do
    c=${s[i]}
    if [[ $c == [A-Za-z0-9/._~-] ]]; then
      REPLY+=$c
    else
      builtin printf -v hex '%%%02X' "'$c"
      REPLY+=$hex
    fi
  done
}

# Escapa "\", ";" y los caracteres de control. Deja el resultado en REPLY.
# Reemplaza en bloque, sin recorrer carácter por carácter: un pegado grande no
# debe congelar la consola.
__termia_escape() {
  emulate -L zsh
  local s=$1 ctrl c hex
  s=${s//\\/\\\\}
  s=${s//;/\\x3b}
  ctrl=${s//[^[:cntrl:]]/}
  if [[ -n $ctrl ]]; then
    for c in ${(u)${(s::)ctrl}}; do
      builtin printf -v hex '\\x%02x' "'$c"
      s=${s//$c/$hex}
    done
  fi
  REPLY=$s
}

__termia_precmd() {
  local ret=$?
  emulate -L zsh
  __termia_codigo=$ret
  if [[ -n $__termia_ran ]]; then
    __termia_osc "133;D;$ret;$__termia_nonce"
    __termia_ran=
  fi
  __termia_secretos_precmd
  __termia_urlencode "$PWD"
  __termia_osc "7;file://${HOST}${REPLY}"
  __termia_osc "133;A;$__termia_nonce"
}

__termia_preexec() {
  emulate -L zsh
  # La línea viaja a la interfaz (título de la pestaña, «Explicar»): si parece
  # tener un secreto, va redactada, con el mismo criterio del historial.
  if __termia_parece_secreto "$1"; then
    REPLY='[línea oculta]'
  else
    __termia_escape "$1"
  fi
  __termia_osc "633;E;${REPLY};$__termia_nonce"
  __termia_osc "133;C;$__termia_nonce"
  __termia_secretos_preexec "${3-$1}"
  __termia_ran=1
}

# Los secretos del Llavero (termia-secreto). Se busca junto a este archivo, así
# también se encuentra cuando una prueba lo carga directo.
. "${${(%):-%x}:A:h}/termia-secretos.zsh"
# Las sugerencias en línea, que usan el detector de secretos de arriba.
. "${${(%):-%x}:A:h}/termia-sugerencias.zsh"

# El precmd de TermIA va primero, para leer el código de salida antes que los
# hooks del usuario. El preexec va al final.
precmd_functions=(__termia_precmd $precmd_functions)
preexec_functions+=(__termia_preexec)

# El texto tenue de las sugerencias se dibuja con zle: solo en una consola
# interactiva con editor de línea. Sus ganchos van después de los de arriba.
if [[ -o interactive && -o zle ]]; then
  __termia_sug_activar
fi
