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

# Aprende una entrada del historial, en orden cronológico.
__termia_sug_aprender() {
  emulate -L zsh
  setopt no_xtrace
  local a=$__termia_sug_anterior b arg k w
  local -a pa pb t
  local -i n mejor
  pa=("${__termia_sug_anterior_p[@]}")
  if ! __termia_sug_valida "$1"; then
    # Corta la cadena: no hay par a través de esta línea.
    __termia_sug_anterior=
    __termia_sug_anterior_p=()
    return 0
  fi
  __termia_sug_lineas+=("$1")
  pb=(${(z)1})
  b=${(j: :)pb}
  __termia_sug_anterior=$b
  __termia_sug_anterior_p=("${pb[@]}")
  [[ -n $a ]] || return 0

  # El par literal.
  k=$a$'\0'$b
  n=$(( ${__termia_sug_par_n[$k]-0} + 1 ))
  mejor=${__termia_sug_par_mejor_n[$a]-0}
  __termia_sug_par_n[$k]=$n
  if (( n >= mejor )); then
    __termia_sug_par_mejor[$a]=$b
    __termia_sug_par_mejor_n[$a]=$n
  fi

  # La plantilla: A simple, con un último argumento que dice algo y que B usa
  # como palabra.
  (( ${#pa} >= 2 )) || return 0
  __termia_sug_simple "${pa[@]}" || return 0
  arg=${pa[-1]}
  __termia_sug_arg_vale "$arg" || return 0
  [[ ${pb[(Ie)$arg]} != 0 ]] || return 0
  for w in "${pb[@]}"; do
    if [[ $w == "$arg" ]]; then
      t+=($'\1')
    else
      t+=("$w")
    fi
  done
  a=${(j: :)pa[1,-2]}
  k=$a$'\0'${(j: :)t}
  n=$(( ${__termia_sug_tpl_n[$k]-0} + 1 ))
  mejor=${__termia_sug_tpl_mejor_n[$a]-0}
  __termia_sug_tpl_n[$k]=$n
  if (( n >= mejor )); then
    __termia_sug_tpl_mejor[$a]=${(j: :)t}
    __termia_sug_tpl_mejor_n[$a]=$n
  fi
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
