# Sugerencias en línea para las consolas de TermIA.
#
# Mientras se escribe, aparece en texto tenue el resto probable del comando; con
# el prompt vacío, lo que suele venir después del comando recién hecho.
#
# ── El motor ────────────────────────────────────────────────────────────────
#
# Aprende del historial, en orden, cada par de comandos seguidos (A y luego B):
#   - el par literal: «después de exactamente A vino B»;
#   - la plantilla: si B usa como palabra el último argumento de A, «después de
#     A con otro argumento, B con ese argumento» (mkdir x → cd x).
# Cada par cuenta sus apariciones. Se usa solo con 2 o más, y gana el más
# frecuente; si empatan, el más reciente. Cuando el historial no sabe nada,
# quedan las reglas fijas de __termia_sug_regla.
#
# Las líneas se comparan por sus palabras (${(z)…}) unidas por un espacio: un
# espacio de más no las vuelve otro comando. Ninguna línea se evalúa nunca: un
# $(…) del historial es solo texto.
#
# Nunca se aprende ni se sugiere una línea con pinta de secreto
# (__termia_parece_secreto, de termia-secretos.zsh) ni una de varias líneas.

# El modelo. Los pares van por «A NUL B» y las plantillas por «clave NUL
# plantilla»: la clave son las palabras de A sin la última, y en la plantilla el
# argumento es el carácter \1.
typeset -ga __termia_sug_lineas __termia_sug_anterior_p
typeset -gA __termia_sug_par_n __termia_sug_par_mejor __termia_sug_par_mejor_n
typeset -gA __termia_sug_tpl_n __termia_sug_tpl_mejor __termia_sug_tpl_mejor_n
# La entrada anterior ya aprendida (vacía si la cadena se cortó) y la sugerencia
# del prompt vacío actual. Con setopt allexport del usuario, el typeset las
# exportaría con un comando dentro: se quitan de la exportación en otro paso.
typeset -g __termia_sug_anterior=${__termia_sug_anterior-}
typeset -g __termia_sug_proxima=${__termia_sug_proxima-}
typeset +x __termia_sug_anterior __termia_sug_proxima

__termia_sug_reiniciar() {
  emulate -L zsh
  setopt no_xtrace
  __termia_sug_lineas=()
  __termia_sug_anterior=
  __termia_sug_anterior_p=()
  __termia_sug_par_n=()
  __termia_sug_par_mejor=()
  __termia_sug_par_mejor_n=()
  __termia_sug_tpl_n=()
  __termia_sug_tpl_mejor=()
  __termia_sug_tpl_mejor_n=()
}

# ¿Se puede aprender o sugerir esta línea? Con algo escrito, de una sola línea
# y sin pinta de secreto.
__termia_sug_valida() {
  emulate -L zsh
  setopt no_xtrace
  [[ $1 == *[^[:space:]]* && $1 != *[$'\n\r']* ]] || return 1
  ! __termia_parece_secreto "$1"
}

# ¿Las palabras forman un solo comando, sin ;, &&, ||, | ni &?
__termia_sug_simple() {
  emulate -L zsh
  setopt no_xtrace
  local w
  for w; do
    case $w in
      (';'|';;'|'&&'|'||'|'|'|'|&'|'&'|'&|'|'&!') return 1 ;;
    esac
  done
  return 0
}

# ¿La palabra dice algo como argumento? «.», «..», «-», «~» y las opciones no.
__termia_sug_arg_vale() {
  emulate -L zsh
  setopt no_xtrace
  [[ -n $1 && $1 != ('.'|'..'|'-'|'~'|-*) ]]
}

# Aprende entradas del historial, en orden cronológico: una o muchas. Con
# muchas, todo pasa en este bucle, sin una llamada por línea (es lo que más
# cuesta en zsh), y el detector de secretos corre solo si el prefiltro lo pide.
__termia_sug_aprender() {
  emulate -L zsh
  setopt no_xtrace extended_glob
  local linea a=$__termia_sug_anterior b arg clave tpl k w
  local -a pa pb t
  local -i n mejor
  pa=("${__termia_sug_anterior_p[@]}")
  for linea; do
    # Vacía, de varias líneas o con pinta de secreto: no se aprende y corta la
    # cadena, así no hay par a través de ella.
    if [[ $linea != *[^[:space:]]* || $linea == *[$'\n\r']* ]] ||
       { [[ $linea == ${~__termia_secreto_prefiltro} ]] && __termia_parece_secreto "$linea" }; then
      a=
      pa=()
      continue
    fi
    __termia_sug_lineas+=("$linea")
    pb=(${(z)linea})
    b=${(j: :)pb}
    if [[ -n $a ]]; then
      # El par literal.
      k=$a$'\0'$b
      n=$(( ${__termia_sug_par_n[$k]-0} + 1 ))
      mejor=${__termia_sug_par_mejor_n[$a]-0}
      __termia_sug_par_n[$k]=$n
      if (( n >= mejor )); then
        __termia_sug_par_mejor[$a]=$b
        __termia_sug_par_mejor_n[$a]=$n
      fi
      # La plantilla: A simple, con un último argumento que dice algo y que B
      # usa como palabra. Lo barato primero: casi nunca B usa ese argumento.
      arg=${pa[-1]}
      if (( ${#pa} >= 2 )) && [[ ${pb[(Ie)$arg]} != 0 ]] &&
         __termia_sug_arg_vale "$arg" && __termia_sug_simple "${pa[@]}"; then
        t=()
        for w in "${pb[@]}"; do
          if [[ $w == "$arg" ]]; then
            t+=($'\1')
          else
            t+=("$w")
          fi
        done
        clave=${(j: :)pa[1,-2]}
        tpl=${(j: :)t}
        k=$clave$'\0'$tpl
        n=$(( ${__termia_sug_tpl_n[$k]-0} + 1 ))
        mejor=${__termia_sug_tpl_mejor_n[$clave]-0}
        __termia_sug_tpl_n[$k]=$n
        if (( n >= mejor )); then
          __termia_sug_tpl_mejor[$clave]=$tpl
          __termia_sug_tpl_mejor_n[$clave]=$n
        fi
      fi
    fi
    a=$b
    pa=("${pb[@]}")
  done
  __termia_sug_anterior=$a
  __termia_sug_anterior_p=("${pa[@]}")
}

# ── El archivo de historial ─────────────────────────────────────────────────
#
# Cada comando se escribe en el historial apenas se ejecuta, así las demás
# consolas lo aprenden desde su siguiente prompt. Con share_history o
# inc_append_history_time del usuario ya se escribe al momento, y zsh pide no
# juntarlas con esta.
[[ -o share_history || -o inc_append_history_time ]] || setopt inc_append_history

# Lo leído del archivo: su ruta, una firma (inodo, tamaño y fecha), cuántas
# entradas tenía y el texto de la última, para notar si lo recortaron.
typeset -g __termia_sug_hist_archivo=${__termia_sug_hist_archivo-}
typeset -g __termia_sug_hist_firma=${__termia_sug_hist_firma-}
typeset -g __termia_sug_hist_n=${__termia_sug_hist_n-0}
typeset -g __termia_sug_hist_ultima=${__termia_sug_hist_ultima-}
typeset +x __termia_sug_hist_archivo __termia_sug_hist_firma __termia_sug_hist_n __termia_sug_hist_ultima

# Aprende lo nuevo de $HISTFILE. Si el archivo no cambió desde la última vez,
# no lo lee. Si lo recortaron o lo reescribieron, aprende desde cero. Se
# aprenden como máximo sus últimas 5000 entradas.
#
# El archivo se lee con fc -p, que entiende el formato de zsh (las eñes y
# tildes van «metafied»). fc -p -a deja el historial de la consola como estaba
# al salir de la función, y el 0 final impide que se reescriba el archivo.
__termia_sug_leer_historial() {
  emulate -L zsh
  setopt no_xtrace
  local archivo=${HISTFILE-} firma centinela=$'\x1f__termia_sug_centinela__'
  local -i tope=5000 total desde
  local -A st
  local -a claves valores
  [[ -n $archivo && -f $archivo && -r $archivo ]] || return 0
  zmodload -F zsh/stat b:zstat 2>/dev/null || return 0
  zstat -H st -- "$archivo" 2>/dev/null || return 0
  firma="${st[inode]}:${st[size]}:${st[mtime]}"
  [[ $archivo == "$__termia_sug_hist_archivo" && $firma == "$__termia_sug_hist_firma" ]] && return 0

  # Cada entrada queda con su número de orden en el archivo, aunque se lean
  # solo las últimas. La centinela es necesaria: sin ella, la entrada más nueva
  # queda como «evento actual» y no aparece en $history.
  fc -p -a "$archivo" $(( tope + 2 )) 0
  print -s -- "$centinela"
  # Todas de una vez (de una en una cuesta 10 µs cada una), de la más nueva a
  # la más vieja: zsh garantiza ese orden para $history.
  claves=(${(k)history})
  valores=("${(@v)history}")
  if [[ ${valores[1]-} == "$centinela" ]]; then
    claves[1]=()
    valores[1]=()
  fi
  total=${claves[1]-0}

  if [[ $archivo == "$__termia_sug_hist_archivo" ]] && (( __termia_sug_hist_n > 0 )) &&
     [[ -n ${history[$__termia_sug_hist_n]+x} && ${history[$__termia_sug_hist_n]} == "$__termia_sug_hist_ultima" ]]; then
    # Siguen las mismas entradas: solo las nuevas.
    desde=$(( __termia_sug_hist_n + 1 ))
  else
    # La primera vez, otro archivo, uno recortado o reescrito, o más de 5000
    # entradas nuevas: desde cero, con las últimas.
    __termia_sug_reiniciar
    desde=$(( total - tope + 1 ))
    (( desde < 1 )) && desde=1
  fi
  # Las entradas desde la número «desde» son las primeras del arreglo; se
  # aprenden de la más vieja a la más nueva.
  (( total >= desde )) && __termia_sug_aprender "${(@Oa)valores[1,total-desde+1]}"

  __termia_sug_hist_archivo=$archivo
  __termia_sug_hist_firma=$firma
  __termia_sug_hist_n=$total
  __termia_sug_hist_ultima=${valores[1]-}
  # Una consola abierta por días sigue aprendiendo: las líneas para completar
  # mientras se escribe se quedan en las 5000 más nuevas.
  (( ${#__termia_sug_lineas} > tope )) && __termia_sug_lineas=("${(@)__termia_sug_lineas[-tope,-1]}")
  return 0
}

# La regla fija para lo que sigue a un comando, en REPLY (vacío si no hay).
# Las palabras se reusan tal como se escribieron, con sus comillas.
__termia_sug_regla() {
  emulate -L zsh
  setopt no_xtrace
  local url nombre
  local -i i
  local -a w args
  REPLY=
  w=(${(z)1})
  (( ${#w} >= 2 )) || return 0
  __termia_sug_simple "${w[@]}" || return 0
  case ${w[1]} in
    (mkdir)
      # mkdir x, mkdir -p x → cd x. Con varias carpetas no se sabe a cuál.
      for (( i = 2; i <= ${#w}; i++ )); do
        case ${w[i]} in
          (-m|--mode) (( i++ )) ;;
          (-*) ;;
          (*) args+=("${w[i]}") ;;
        esac
      done
      (( ${#args} == 1 )) && __termia_sug_arg_vale "${args[1]}" && REPLY="cd ${args[1]}"
      ;;
    (python|python3|python3.<->)
      # python3 -m venv x → source x/bin/activate.
      [[ ${w[2]-} == -m && ${w[3]-} == venv ]] || return 0
      for (( i = 4; i <= ${#w}; i++ )); do
        [[ ${w[i]} == -* ]] || args+=("${w[i]}")
      done
      (( ${#args} == 1 )) && __termia_sug_arg_vale "${args[1]}" && REPLY="source ${args[1]}/bin/activate"
      ;;
    (git)
      case ${w[2]} in
        (clone)
          # git clone <url> → cd <repo>; git clone <url> <carpeta> → cd <carpeta>.
          # Se saltan las opciones y el valor de las que llevan uno aparte.
          for (( i = 3; i <= ${#w}; i++ )); do
            case ${w[i]} in
              (-b|--branch|--depth|-o|--origin|-c|--config|-j|--jobs|-u|--upload-pack|--reference|--reference-if-able|--template|--separate-git-dir|--shallow-since|--shallow-exclude|--filter|--server-option|--bundle-uri)
                (( i++ )) ;;
              # Un clon sin copia de trabajo no deja una carpeta a la que ir.
              (--bare|--mirror) return 0 ;;
              (-*) ;;
              (*) args+=("${w[i]}") ;;
            esac
          done
          if (( ${#args} == 2 )); then
            __termia_sug_arg_vale "${args[2]}" && REPLY="cd ${args[2]}"
          elif (( ${#args} == 1 )); then
            url=${(Q)args[1]}
            while [[ $url == */ ]]; do
              url=${url%/}
            done
            url=${url%.git}
            nombre=${url##*[/:]}
            __termia_sug_arg_vale "$nombre" && REPLY="cd ${(q-)nombre}"
          fi
          ;;
        (switch|checkout)
          # git switch -c rama, git checkout -b rama → git push -u origin rama.
          for (( i = 3; i < ${#w}; i++ )); do
            if [[ ${w[2]} == switch && ${w[i]} == (-c|-C|--create|--force-create) ]] ||
               [[ ${w[2]} == checkout && ${w[i]} == (-b|-B) ]]; then
              __termia_sug_arg_vale "${w[i+1]}" && REPLY="git push -u origin ${w[i+1]}"
              return 0
            fi
          done
          ;;
      esac
      ;;
  esac
  return 0
}

# Lo que se sugiere con el prompt vacío después de un comando que terminó con
# ese código, en REPLY (vacío si no hay). Primero el par literal, después la
# plantilla con el argumento nuevo y al final la regla fija.
__termia_sug_siguiente() {
  emulate -L zsh
  setopt no_xtrace
  local cmd clave tpl s=
  local -a w
  REPLY=
  # Después de un comando que no existe, nada.
  [[ ${2-} == 127 ]] && return 0
  __termia_sug_valida "${1-}" || return 0
  w=(${(z)1})
  cmd=${(j: :)w}
  if (( ${__termia_sug_par_mejor_n[$cmd]-0} >= 2 )); then
    s=${__termia_sug_par_mejor[$cmd]}
  else
    clave=
    if (( ${#w} >= 2 )) && __termia_sug_simple "${w[@]}" && __termia_sug_arg_vale "${w[-1]}"; then
      clave=${(j: :)w[1,-2]}
    fi
    if [[ -n $clave ]] && (( ${__termia_sug_tpl_mejor_n[$clave]-0} >= 2 )); then
      tpl=${__termia_sug_tpl_mejor[$clave]}
      s=${tpl//$'\1'/${w[-1]}}
    else
      __termia_sug_regla "$1"
      s=$REPLY
      REPLY=
    fi
  fi
  # La sugerencia final se revisa otra vez: una plantilla puede traer un secreto
  # en el argumento nuevo.
  [[ -n $s ]] && __termia_sug_valida "$s" && REPLY=$s
  return 0
}

# La sugerencia completa para lo escrito (la línea entera), en REPLY. Primero
# la del prompt vacío, si empieza con lo escrito; si no, la línea más reciente
# del historial que empieza con lo escrito y es más larga.
__termia_sug_para() {
  emulate -L zsh
  setopt no_xtrace
  local pre=${1-} p=$__termia_sug_proxima
  REPLY=
  if [[ -z $pre ]]; then
    REPLY=$p
    return 0
  fi
  if (( ${#p} > ${#pre} )) && [[ ${p[1,${#pre}]} == "$pre" ]]; then
    REPLY=$p
    return 0
  fi
  # (b) protege los *, [ y ? escritos: no se leen como patrón.
  REPLY=${__termia_sug_lineas[(R)${(b)pre}?*]}
  return 0
}

# ── El texto tenue y las teclas ─────────────────────────────────────────────
#
# El texto tenue es POSTDISPLAY, pintado con fg=8 (el brightBlack del tema) por
# una entrada de region_highlight marcada con memo=termia-sug. Se calcula antes
# de cada redibujo (zle-line-pre-redraw), solo en el prompt principal, sin
# recorrer el historial y con el cursor al final.
#
# Tab, → y Fin se envuelven: con texto tenue a la vista lo ponen en la línea
# (nunca la ejecutan); sin él, llaman al widget que tenían antes, sea cual sea.
# Enter también se envuelve, para borrar el texto tenue antes del último
# redibujo de la línea.

# El archivo de marca que apaga las sugerencias (lo deja TermIA cuando se
# apagan en Configuración). Su ruta llega en el entorno y pasa a una variable de
# la shell sin exportar: los programas de la consola no la ven.
typeset -g __termia_sug_apagadas=${TERMIA_SUGERENCIAS_APAGADAS-${__termia_sug_apagadas-}}
typeset +x __termia_sug_apagadas
builtin unset TERMIA_SUGERENCIAS_APAGADAS

# El último comando que corrió en esta consola, tal como se escribió (de
# preexec), si corrió uno desde el prompt anterior, si las sugerencias están
# apagadas, el texto tenue a la vista, el cálculo guardado para lo escrito y si
# la línea se está cerrando (Enter).
typeset -g __termia_sug_ultimo= __termia_sug_corrio= __termia_sug_off=
typeset -g __termia_sug_texto= __termia_sug_buffer= __termia_sug_cache= __termia_sug_calculado= __termia_sug_cerrando=
# Si una búsqueda incremental (Ctrl-R) está en curso.
typeset -g __termia_sug_buscando=
typeset +x __termia_sug_ultimo __termia_sug_corrio __termia_sug_off __termia_sug_texto __termia_sug_buffer \
  __termia_sug_cache __termia_sug_calculado __termia_sug_cerrando __termia_sug_buscando

__termia_sug_preexec() {
  emulate -L zsh
  setopt no_xtrace
  __termia_sug_ultimo=$1
  __termia_sug_corrio=1
}

# Antes de cada prompt: revisa el archivo de marca, aprende lo nuevo del
# historial y calcula la sugerencia del prompt vacío. Tras un Enter vacío no
# corrió nada: se conserva la anterior.
__termia_sug_precmd() {
  emulate -L zsh
  setopt no_xtrace
  local REPLY
  if [[ -n $__termia_sug_apagadas && -e $__termia_sug_apagadas ]]; then
    __termia_sug_off=1
    __termia_sug_corrio=
    __termia_sug_proxima=
    return 0
  fi
  __termia_sug_off=
  __termia_sug_leer_historial
  if [[ -n $__termia_sug_corrio ]]; then
    __termia_sug_corrio=
    __termia_sug_siguiente "$__termia_sug_ultimo" "${__termia_codigo-0}"
    __termia_sug_proxima=$REPLY
  fi
}

# Muestra $1 como texto tenue después de lo escrito (vacío: lo quita).
__termia_sug_mostrar() {
  emulate -L zsh
  setopt no_xtrace
  region_highlight=("${(@)region_highlight:#*memo=termia-sug*}")
  POSTDISPLAY=$1
  __termia_sug_texto=$1
  [[ -n $1 ]] && region_highlight+=("${#BUFFER} $(( ${#BUFFER} + ${#1} )) fg=8,memo=termia-sug")
  return 0
}

# zle-line-pre-redraw no corre antes del primer dibujo de la línea: el texto
# tenue del prompt vacío se pone aquí.
__termia_sug_inicio() {
  emulate -L zsh
  setopt no_xtrace
  __termia_sug_cerrando=
  __termia_sug_calculado=
  __termia_sug_redibujar
}

__termia_sug_redibujar() {
  emulate -L zsh
  setopt no_xtrace
  local REPLY nuevo=
  # Otro widget usa lo que rodea la línea: un minibuffer (replace-string,
  # execute-named-command) pone PREDISPLAY, y narrow-to-region su POSTDISPLAY.
  # No se muestra nada y no se toca lo suyo.
  if [[ -n $PREDISPLAY || ( -n $POSTDISPLAY && $POSTDISPLAY != "$__termia_sug_texto" ) ]]; then
    if [[ -n $__termia_sug_texto && $POSTDISPLAY == "$__termia_sug_texto" ]]; then
      __termia_sug_mostrar ''
    elif [[ -n $__termia_sug_texto ]]; then
      region_highlight=("${(@)region_highlight:#*memo=termia-sug*}")
      __termia_sug_texto=
    fi
    return 0
  fi
  if [[ -z $__termia_sug_off && -z $__termia_sug_cerrando && -z $__termia_sug_buscando && $CONTEXT == start ]] &&
     (( HISTNO == HISTCMD && CURSOR == ${#BUFFER} )); then
    # Lo escrito no cambió: no se recalcula.
    if [[ -z $__termia_sug_calculado || $BUFFER != "$__termia_sug_buffer" ]]; then
      __termia_sug_para "$BUFFER"
      __termia_sug_buffer=$BUFFER
      __termia_sug_cache=${REPLY:${#BUFFER}}
      __termia_sug_calculado=1
    fi
    nuevo=$__termia_sug_cache
  fi
  [[ $nuevo == "$__termia_sug_texto" && $POSTDISPLAY == "$nuevo" ]] || __termia_sug_mostrar "$nuevo"
}

__termia_sug_fin() {
  emulate -L zsh
  setopt no_xtrace
  __termia_sug_mostrar ''
}

# Quita el texto tenue y redibuja la línea ya, sin él: antes de que una tecla o
# Ctrl-C la corten (si no, queda en la pantalla tal cual, con el texto tenue).
__termia_sug_quitar() {
  emulate -L zsh
  setopt no_xtrace
  __termia_sug_mostrar ''
  zle -R
}

# Ctrl-C corta la línea sin pasar por zle-line-finish: con texto tenue a la
# vista, quedaría en la pantalla. En el prompt principal, el trap lo quita y
# corta la línea como lo hace zle (send-break). No puede devolver 128 + señal
# ahí: con un TRAPINT que lo hace, zsh se salta el primer gancho del prompt
# siguiente, que suele ser el de TermIA. La única diferencia con zsh sin trap:
# después de un Ctrl-C en el prompt, $? queda en 1 y no en 130. En lo demás
# (PS2, vared, un comando en curso), Ctrl-C hace exactamente lo de siempre.
__termia_sug_trapint() {
  if [[ ${CONTEXT-} == start ]] && zle; then
    [[ -n ${__termia_sug_texto-} ]] && zle __termia_sug_quitar
    zle send-break
    return 0
  fi
  return $(( 128 + $1 ))
}

# ¿El usuario ya atrapa Ctrl-C? Un trap de texto (trap '…' INT) no se ve desde
# una subshell: se lista en un archivo de su carpeta temporal privada.
__termia_sug_hay_trapint() {
  emulate -L zsh
  setopt no_xtrace
  local archivo t
  (( ${+functions[TRAPINT]} )) && return 0
  # Sin una carpeta temporal propia no se puede saber: se supone que sí.
  [[ -n ${TMPDIR-} && -d $TMPDIR && -O $TMPDIR ]] || return 0
  archivo=${TMPDIR%/}/termia-traps.$$
  { builtin trap >| $archivo } 2>/dev/null || return 0
  t=$(<$archivo)
  { zmodload -F zsh/files b:zf_rm 2>/dev/null && zf_rm -f -- $archivo } || command rm -f -- $archivo
  [[ $'\n'$t == *$'\n'trap\ --\ *\ INT* ]]
}

# Si hay texto tenue a la vista, lo pone en la línea con el cursor al final.
__termia_sug_aceptar() {
  emulate -L zsh
  setopt no_xtrace
  [[ -n $__termia_sug_texto && $POSTDISPLAY == "$__termia_sug_texto" ]] || return 1
  BUFFER+=$__termia_sug_texto
  CURSOR=${#BUFFER}
  __termia_sug_mostrar ''
  return 0
}

# Los envoltorios. Cada uno se registra como __termia_sug_<tipo>_<widget que
# tenía la tecla>, y de ahí saca a quién llamar. Sin emulate: el widget del
# usuario corre con sus propias opciones.
__termia_sug_acepta() {
  __termia_sug_aceptar && return 0
  zle "${WIDGET#__termia_sug_acepta_}" -- "$@"
}

__termia_sug_limpia() {
  __termia_sug_cerrando=1
  __termia_sug_mostrar ''
  zle "${WIDGET#__termia_sug_limpia_}" -- "$@"
}

# Ctrl-G (send-break) corta la línea sin redibujarla: el texto tenue se quita
# antes. Si la tecla hace otra cosa, el texto tenue vuelve en el redibujo.
__termia_sug_corta() {
  zle __termia_sug_quitar
  zle "${WIDGET#__termia_sug_corta_}" -- "$@"
}

# La búsqueda incremental (Ctrl-R) dibuja la línea a su manera: mientras dura,
# no hay texto tenue.
__termia_sug_busca() {
  local ret
  __termia_sug_buscando=1
  __termia_sug_mostrar ''
  zle ".$WIDGET" -- "$@"
  ret=$?
  __termia_sug_buscando=
  return ret
}

# Engancha el texto tenue y las teclas. Solo una vez, y no si otro plugin de
# sugerencias ya dibuja su propio texto tenue.
__termia_sug_activar() {
  emulate -L zsh
  setopt no_xtrace
  local linea seq tipo orig
  local -a w
  local -A tenia
  (( ${+functions[__termia_sug_activo]} )) && return 0
  (( ${+widgets[autosuggest-accept]} || ${+functions[_zsh_autosuggest_start]} )) && return 0
  __termia_sug_activo() { : }

  autoload -Uz add-zle-hook-widget
  zle -N __termia_sug_quitar
  add-zle-hook-widget line-init __termia_sug_inicio
  add-zle-hook-widget line-pre-redraw __termia_sug_redibujar
  add-zle-hook-widget line-finish __termia_sug_fin
  precmd_functions+=(__termia_sug_precmd)
  preexec_functions+=(__termia_sug_preexec)
  # emulate -L también deja los traps locales a la función: este tiene que quedar.
  if ! __termia_sug_hay_trapint; then
    setopt no_local_traps
    functions[TRAPINT]=$functions[__termia_sug_trapint]
  fi

  # Lo que tenía cada tecla, con una sola subshell. Una tecla sin nada atado
  # tenía undefined-key; una atada a un texto (bindkey -s) no se envuelve.
  for linea in "${(@f)$(builtin bindkey -M main -L)}"; do
    w=(${(z)linea})
    [[ ${w[1]-} == bindkey ]] || continue
    if [[ ${w[2]-} == \"*\" && -n ${w[3]-} ]]; then
      tenia[${(Q)w[2]}]=${w[3]}
    elif [[ ${w[2]-} == -s && ${w[3]-} == \"*\" ]]; then
      tenia[${(Q)w[3]}]=-s
    fi
  done
  for seq tipo in '^I' acepta '^[[C' acepta '^[OC' acepta '^[[F' acepta '^[OF' acepta '^M' limpia '^J' limpia '^G' corta; do
    orig=${tenia[$seq]-undefined-key}
    [[ $orig == __termia_sug_* ]] && continue
    (( ${+widgets[$orig]} )) || continue
    zle -N "__termia_sug_${tipo}_$orig" "__termia_sug_$tipo"
    builtin bindkey -M main "$seq" "__termia_sug_${tipo}_$orig"
  done
  # Las búsquedas incrementales de zsh, por nombre: así valen con cualquier
  # tecla. Una que el usuario ya redefinió queda como está.
  for orig in history-incremental-search-backward history-incremental-search-forward \
              history-incremental-pattern-search-backward history-incremental-pattern-search-forward; do
    [[ ${widgets[$orig]-} == builtin ]] && zle -N "$orig" __termia_sug_busca
  done
}
