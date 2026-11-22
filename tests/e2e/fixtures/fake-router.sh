#!/bin/sh
# Un script de router falso para las pruebas. Uso:
#   fake-router.sh listar <registro>
#   fake-router.sh abrir <registro> <puerto>
#   fake-router.sh cerrar <registro> <puerto>
# Anota las llamadas en <registro>. No usa variables TERMIA_*: el entorno de
# los programas externos las filtra, por eso la ruta llega como argumento.
case "$1" in
  listar)
    echo "ON TCP 9999 -> 192.168.0.5:9999 dev-9999"
    echo "ON TCP 7547 -> 192.168.0.1:7547 SISTEMA_X  [protegida]"
    ;;
  abrir)
    echo "open $3" >> "$2"
    echo "puerto $3 abierto"
    ;;
  cerrar)
    echo "close $3" >> "$2"
    echo "puerto $3 cerrado"
    ;;
  *)
    echo "uso desconocido" >&2
    exit 2
    ;;
esac
