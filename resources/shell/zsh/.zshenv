# Integración de shell de TermIA.
#
# TermIA arranca zsh con ZDOTDIR apuntando a esta carpeta. Cada archivo de aquí
# carga el archivo del mismo nombre del usuario, con ZDOTDIR apuntando a la
# carpeta del usuario mientras lo carga, y nunca lo modifica. Al final de
# .zshrc se restaura el ZDOTDIR original.

__termia_zdotdir=$ZDOTDIR

# El nonce identifica las marcas de esta consola. Queda en una variable de la
# shell, sin exportar: los programas que corren en la consola no lo ven y no
# pueden imitar las marcas.
typeset -g __termia_nonce=${TERMIA_NONCE-}
builtin unset TERMIA_NONCE

if [[ -n "$TERMIA_USER_ZDOTDIR" && "$TERMIA_USER_ZDOTDIR" != "$__termia_zdotdir" && -f "$TERMIA_USER_ZDOTDIR/.zshenv" ]]; then
  ZDOTDIR=$TERMIA_USER_ZDOTDIR
  . "$TERMIA_USER_ZDOTDIR/.zshenv"
  # El .zshenv del usuario puede definir su propio ZDOTDIR.
  TERMIA_USER_ZDOTDIR=$ZDOTDIR
  ZDOTDIR=$__termia_zdotdir
fi
