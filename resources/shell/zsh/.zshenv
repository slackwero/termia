# Integración de shell de TermIA.
#
# TermIA arranca zsh con ZDOTDIR apuntando a esta carpeta. Cada archivo de aquí
# carga el archivo del mismo nombre del usuario, con ZDOTDIR apuntando a la
# carpeta del usuario mientras lo carga, y nunca lo modifica. Al final de
# .zshrc se restaura el ZDOTDIR original.

__termia_zdotdir=$ZDOTDIR

# El nonce identifica las marcas de esta consola. Llega en un archivo de un solo
# uso (TERMIA_NONCE_FILE): se lee y se borra antes de que corra cualquier
# archivo del usuario. Queda en una variable de la shell, sin exportar. El
# entorno de la shell solo conserva la ruta de un archivo que ya no existe: ni
# los programas de la consola ni `ps -E` pueden obtener el nonce.
typeset -g __termia_nonce=
typeset +x __termia_nonce
if [[ -n "${TERMIA_NONCE_FILE-}" ]]; then
  if [[ -f "$TERMIA_NONCE_FILE" && ! -L "$TERMIA_NONCE_FILE" ]]; then
    __termia_nonce=$(<"$TERMIA_NONCE_FILE")
  fi
  # Rutas absolutas: un rm o rmdir puesto antes en el PATH no debe recibir esto.
  /bin/rm -f -- "$TERMIA_NONCE_FILE" 2>/dev/null
  /bin/rmdir -- "${TERMIA_NONCE_FILE:h}" 2>/dev/null
  builtin unset TERMIA_NONCE_FILE
fi

if [[ -n "$TERMIA_USER_ZDOTDIR" && "$TERMIA_USER_ZDOTDIR" != "$__termia_zdotdir" && -f "$TERMIA_USER_ZDOTDIR/.zshenv" ]]; then
  ZDOTDIR=$TERMIA_USER_ZDOTDIR
  . "$TERMIA_USER_ZDOTDIR/.zshenv"
  # El .zshenv del usuario puede definir su propio ZDOTDIR.
  TERMIA_USER_ZDOTDIR=$ZDOTDIR
  ZDOTDIR=$__termia_zdotdir
fi
