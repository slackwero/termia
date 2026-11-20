# Integración de shell de TermIA: carga el .zshrc del usuario sin modificarlo
# y agrega las marcas que TermIA lee para saber qué pasa en cada consola:
#   OSC 133;A        empieza el prompt
#   OSC 133;C        empieza un comando
#   OSC 133;D;<n>    terminó el comando, con su código de salida
#   OSC 7;file://…   la carpeta actual
#   OSC 633;E;…      la línea de comando (escape al estilo de VS Code)

# /etc/zshrc de macOS ya definió HISTFILE=${ZDOTDIR:-$HOME}/.zsh_history con el
# ZDOTDIR de TermIA. Se devuelve el historial a la carpeta del usuario.
if [[ "$HISTFILE" == "$__termia_zdotdir/.zsh_history" ]]; then
  HISTFILE="$TERMIA_USER_ZDOTDIR/.zsh_history"
fi

if [[ -n "$TERMIA_USER_ZDOTDIR" && "$TERMIA_USER_ZDOTDIR" != "$__termia_zdotdir" && -f "$TERMIA_USER_ZDOTDIR/.zshrc" ]]; then
  ZDOTDIR=$TERMIA_USER_ZDOTDIR
  . "$TERMIA_USER_ZDOTDIR/.zshrc"
  ZDOTDIR=$__termia_zdotdir
fi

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
__termia_escape() {
  emulate -L zsh
  local s=$1 c hex i
  REPLY=
  for (( i = 1; i <= ${#s}; i++ )); do
    c=${s[i]}
    case $c in
      '\') REPLY+='\\' ;;
      ';') REPLY+='\x3b' ;;
      [[:cntrl:]])
        builtin printf -v hex '\\x%02x' "'$c"
        REPLY+=$hex
        ;;
      *) REPLY+=$c ;;
    esac
  done
}

__termia_precmd() {
  local ret=$?
  if [[ -n $__termia_ran ]]; then
    __termia_osc "133;D;$ret"
    __termia_ran=
  fi
  __termia_urlencode "$PWD"
  __termia_osc "7;file://${HOST}${REPLY}"
  __termia_osc "133;A"
}

__termia_preexec() {
  __termia_escape "$1"
  __termia_osc "633;E;${REPLY}"
  __termia_osc "133;C"
  __termia_ran=1
}

# El precmd de TermIA va primero, para leer el código de salida antes que los
# hooks del usuario. El preexec va al final.
precmd_functions=(__termia_precmd ${precmd_functions[@]})
preexec_functions+=(__termia_preexec)

# Se restaura el ZDOTDIR original. Así zsh lee el .zlogin del usuario por su cuenta.
if [[ "$TERMIA_USER_ZDOTDIR" == "$HOME" ]]; then
  builtin unset ZDOTDIR
else
  ZDOTDIR=$TERMIA_USER_ZDOTDIR
fi
builtin unset TERMIA_USER_ZDOTDIR __termia_zdotdir
