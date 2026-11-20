# Integración de shell de TermIA: carga el .zprofile del usuario sin modificarlo.

if [[ -n "$TERMIA_USER_ZDOTDIR" && "$TERMIA_USER_ZDOTDIR" != "$__termia_zdotdir" && -f "$TERMIA_USER_ZDOTDIR/.zprofile" ]]; then
  ZDOTDIR=$TERMIA_USER_ZDOTDIR
  . "$TERMIA_USER_ZDOTDIR/.zprofile"
  ZDOTDIR=$__termia_zdotdir
fi
