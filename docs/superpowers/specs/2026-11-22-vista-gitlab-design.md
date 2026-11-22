# Vista GitLab: diseño

Fecha: 2026-11-22. Reemplaza la vista "Merge requests y pipelines" de `2026-11-22-funciones-pendientes-design.md`.

## Por qué

La vista de merge requests seguía al repo de la consola activa: en una carpeta que no es un repo decía "Abre una consola dentro de un repo git" y no servía. El usuario quiere una sección **global de GitLab**, independiente de la consola, que hoy muestre **sus merge requests abiertos** y mañana otras cosas de GitLab.

Conectar con OAuth no es posible: exige registrar una aplicación en gitlab.com, y el usuario no puede hacerlo. Se usa un **token personal** con permiso `read_api`.

## Qué hace

**Sin conexión** (no hay token en el Llavero):

```
GITLAB
Conecta TermIA con tu cuenta de gitlab.com
para ver tus merge requests.
[Conectar]
```

1. **Conectar** abre en el navegador la página de tokens personales de gitlab.com con el nombre y el permiso ya puestos: `https://gitlab.com/-/user_settings/personal_access_tokens?name=TermIA&scopes=read_api`. El usuario elige el vencimiento y crea el token.
2. En TermIA aparece un campo de contraseña **Pega el token** con **Guardar** y **Cancelar**.
3. **Guardar** manda el token al proceso principal, que lo prueba con `GET /api/v4/user`:
   - si GitLab lo acepta, lo guarda en el Llavero y la vista pasa a "conectado como `<usuario>`";
   - si lo rechaza, dice "GitLab rechazó el token" y no guarda nada.

**Conectado:**

```
GITLAB · @usuario              [Actualizar]
Mis merge requests abiertos (3)
  Update security policies          Borrador
  grupo/proyecto!15 · hace 2 días
  ...
[Desconectar]
```

- Lista `GET /api/v4/merge_requests?scope=created_by_me&state=opened&order_by=updated_at&per_page=50`, de todo gitlab.com, los más recientes primero.
- Cada fila: título, la referencia completa (`grupo/proyecto!15`), hace cuánto se actualizó, y las marcas **Borrador** y **Con conflictos** si corresponde. Un clic abre el MR en el navegador.
- Se refresca al abrir la vista, cada 60 s mientras está visible y la ventana tiene el foco, y con **Actualizar** (que salta un caché de 15 s).
- Si GitLab rechaza el token guardado (vencido o revocado), la vista lo dice y vuelve a ofrecer **Conectar**.
- **Desconectar**, con confirmación, borra el token del Llavero.

## Reglas

- El token solo viaja una vez de la interfaz al proceso principal (al guardar). Nunca vuelve a la interfaz, a un archivo ni a un registro. El campo se vacía al guardar o cancelar.
- Se guarda con `/usr/bin/security` en el mismo ítem que usa `termia-secreto guardar gitlab GITLAB_TOKEN` (servicio `termia:<gitlab.secreto>`, cuenta `GITLAB_TOKEN`), así que ambos caminos sirven. El valor va por la **entrada estándar** de `security -i`, nunca como argumento: un argumento se ve en la lista de procesos.
- Antes de guardar se valida el formato: entre 20 y 255 caracteres de `[A-Za-z0-9_.-]`. Así nada raro llega a `security -i`.
- El token solo se manda a `https://gitlab.com`, sin seguir redirecciones. Los enlaces que llegan a la interfaz son `https` de `gitlab.com`.
- Los mensajes de error son fijos: nunca se muestra el cuerpo de una respuesta de GitLab.

## Lo que se va

- La parte de GitHub (`gh`), el PR de la rama, el pipeline de la rama y la lista de MRs del repo de la consola.
- `gitlab.hosts` de `config.json`: con una vista global, solo se habla con gitlab.com. `gitlab.secreto` se mantiene.

## Enfoques considerados

- **OAuth con un botón que abre GitLab y devuelve el token solo:** descartado. Requiere registrar una aplicación en gitlab.com.
- **Token manual con `termia-secreto` y sin botón:** funciona, pero obliga a ir a la terminal y saber el comando.
- **Token personal pegado en un campo de la vista (elegido):** un clic abre la página del token con todo puesto, y TermIA lo prueba antes de guardarlo.

## Fuera de alcance

- Otras cosas de GitLab (MRs para revisar, pipelines, issues): vendrán después.
- GitLab autoalojado.

## Pruebas

- Unitarias: lectura de la lista de MRs y del usuario, validación del formato del token, guardado por la entrada estándar (nunca como argumento), errores 401 y de red con mensajes fijos, caché.
- De punta a punta, con una API de GitLab falsa (`TERMIA_GITLAB_API`) y un `security` falso (`TERMIA_SECURITY_BIN`): conectar con un token rechazado y luego con uno válido, ver la lista, abrir un MR, desconectar.
