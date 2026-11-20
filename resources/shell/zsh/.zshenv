# Integración de shell de TermIA.
#
# TermIA arranca zsh con ZDOTDIR apuntando a esta carpeta. Cada archivo de aquí
# carga el archivo del mismo nombre del usuario, con ZDOTDIR apuntando a la
# carpeta del usuario mientras lo carga, y nunca lo modifica. Al final de
# .zshrc se restaura el ZDOTDIR original.

__termia_zdotdir=$ZDOTDIR

if [[ -n "$TERMIA_USER_ZDOTDIR" && "$TERMIA_USER_ZDOTDIR" != "$__termia_zdotdir" && -f "$TERMIA_USER_ZDOTDIR/.zshenv" ]]; then
  ZDOTDIR=$TERMIA_USER_ZDOTDIR
  . "$TERMIA_USER_ZDOTDIR/.zshenv"
  # El .zshenv del usuario puede definir su propio ZDOTDIR.
  TERMIA_USER_ZDOTDIR=$ZDOTDIR
  ZDOTDIR=$__termia_zdotdir
fi
