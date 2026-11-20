# Integración de shell de TermIA: carga el .zshrc del usuario sin modificarlo
# y agrega las marcas que TermIA lee para saber qué pasa en cada consola
# (ver termia-hooks.zsh).

# /etc/zshrc de macOS ya definió HISTFILE=${ZDOTDIR:-$HOME}/.zsh_history con el
# ZDOTDIR de TermIA. Se devuelve el historial a la carpeta del usuario.
if [[ "${HISTFILE-}" == "$__termia_zdotdir/.zsh_history" ]]; then
  HISTFILE="$TERMIA_USER_ZDOTDIR/.zsh_history"
fi

if [[ -n "$TERMIA_USER_ZDOTDIR" && "$TERMIA_USER_ZDOTDIR" != "$__termia_zdotdir" && -f "$TERMIA_USER_ZDOTDIR/.zshrc" ]]; then
  ZDOTDIR=$TERMIA_USER_ZDOTDIR
  . "$TERMIA_USER_ZDOTDIR/.zshrc"
  ZDOTDIR=$__termia_zdotdir
fi

# Primero se restaura el ZDOTDIR original: así zsh lee el .zlogin del usuario
# por su cuenta, y las zsh que se abran desde la consola usan la configuración
# del usuario aunque algo de abajo fallara.
if [[ "$TERMIA_USER_ZDOTDIR" == "$HOME" ]]; then
  builtin unset ZDOTDIR
else
  ZDOTDIR=$TERMIA_USER_ZDOTDIR
fi

. "$__termia_zdotdir/termia-hooks.zsh"

builtin unset TERMIA_USER_ZDOTDIR __termia_zdotdir
