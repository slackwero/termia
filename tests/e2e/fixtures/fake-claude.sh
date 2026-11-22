#!/bin/sh
# Un «claude» falso para las pruebas: guarda lo que recibe por la entrada
# estándar en $HOME/entrada-claude.txt y responde con un texto fijo. No usa
# variables TERMIA_*: el entorno de los programas externos las filtra, pero
# HOME sí llega y en las pruebas es una carpeta temporal.
cat > "$HOME/entrada-claude.txt"
echo "EXPLICACIÓN FALSA: falta el archivo"
