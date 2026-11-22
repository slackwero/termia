# Vista GitLab: diseño

Fecha: 2026-11-22. Reemplaza la vista "Merge requests y pipelines" de `2026-11-22-funciones-pendientes-design.md`.

## Por qué

La vista de merge requests seguía al repo de la consola activa: en una carpeta que no es un repo decía "Abre una consola dentro de un repo git" y no servía. El usuario quiere una sección **global de GitLab**, independiente de la consola, que hoy muestre **sus merge requests abiertos** y mañana otras cosas de GitLab.

Se conecta con **OAuth** (autorización con PKCE y retorno a `http://127.0.0.1:7181/callback`): el usuario registra una aplicación en su cuenta de gitlab.com (sin secreto, permiso `read_api`) y su **Application ID** va en `config.json` como `gitlab.aplicacion`. Un token personal guardado con `termia-secreto guardar gitlab GITLAB_TOKEN` sigue sirviendo de respaldo.

## Qué hace

**Sin conexión:**

```
GITLAB
Conecta TermIA con tu cuenta de gitlab.com
para ver tus merge requests.
[Conectar]
```

Si `config.json` no tiene `gitlab.aplicacion`, en vez del botón se explica qué falta.

1. **Conectar** genera un verificador PKCE y un `state` al azar, abre un servidor solo en `127.0.0.1:7181` y abre en el navegador `https://gitlab.com/oauth/authorize?client_id=…&redirect_uri=…&response_type=code&state=…&scope=read_api&code_challenge=…&code_challenge_method=S256`. La vista dice "Autoriza a TermIA en la página de GitLab que se abrió en tu navegador" con **Cancelar**.
2. El usuario aprieta **Authorize** en GitLab. GitLab vuelve a `/callback` con `code` y `state`. Si `state` no coincide o GitLab devuelve `error`, no se sigue.
3. TermIA cambia el `code` por los tokens (`POST /oauth/token` con `code_verifier`), pide `GET /api/v4/user`, guarda el **refresh token** en el Llavero y le muestra al navegador una página "TermIA quedó conectada a GitLab. Ya puedes cerrar esta pestaña.". La ventana de TermIA pasa al frente.
4. Si nadie vuelve en 5 minutos, o el usuario cancela, el servidor se cierra.

**Tokens:** el de acceso dura 2 horas y vive solo en memoria. Antes de que venza (o si GitLab responde 401), TermIA lo renueva con el refresh token (`grant_type=refresh_token`); cada renovación trae un refresh token nuevo, que reemplaza al anterior en el Llavero. Si la renovación falla, la vista pasa a "rechazada" y ofrece **Conectar** otra vez. Sin conexión OAuth, si hay un token personal en `termia:<gitlab.secreto>`, se usa ese (con `PRIVATE-TOKEN`).

**Conectado:**

```
GITLAB                         [Actualizar]
@usuario
Mis merge requests abiertos (3)
  Update security policies          Borrador
  grupo/proyecto!15 · hace 2 días
  ...
[Desconectar]
```

- Lista `GET /api/v4/merge_requests?scope=created_by_me&state=opened&order_by=updated_at&per_page=50`, de todo gitlab.com, los más recientes primero.
- Cada fila: título, la referencia completa (`grupo/proyecto!15`), hace cuánto se actualizó, y las marcas **Borrador** y **Con conflictos** si corresponde. Un clic abre el MR en el navegador.
- Nada se corta ni empuja la barra hacia el lado. El usuario va en su propia línea, porque uno largo dejaba **Actualizar** fuera de la barra. La referencia se parte en varias líneas y el "hace cuánto" va aparte, porque con rutas de grupo largas los puntos suspensivos se lo comían.
- Se refresca al abrir la vista, cada 60 s mientras está visible y la ventana tiene el foco, y con **Actualizar** (que salta un caché de 15 s).
- Si GitLab rechaza el token guardado (vencido o revocado), la vista lo dice y vuelve a ofrecer **Conectar**.
- **Desconectar**, con confirmación, borra el token del Llavero.

## Reglas

- Los tokens nunca llegan a la interfaz, a un archivo ni a un registro.
- Se guardan con `/usr/bin/security`: el refresh token en `termia:gitlab-oauth` (cuenta `GITLAB_REFRESH`). El valor va por la **entrada estándar** de `security -i`, nunca como argumento: un argumento se ve en la lista de procesos. Antes de guardar se valida el formato (20 a 255 caracteres de `[A-Za-z0-9_.-]`) y después se lee de vuelta para confirmar.
- El servidor de retorno escucha solo en `127.0.0.1`, acepta solo `GET /callback` con el `state` de esta conexión y se cierra al terminar.
- Los tokens solo se mandan a `https://gitlab.com`, sin seguir redirecciones. Los enlaces que llegan a la interfaz son `https` de `gitlab.com`.
- Los mensajes de error son fijos: nunca se muestra el cuerpo de una respuesta de GitLab.
- **Desconectar** borra solo la vía en uso: con OAuth, revoca en GitLab (si falla, no importa) y borra la conexión; con el token personal, lo borra, y la confirmación avisa que GitLab no lo vuelve a mostrar. Con el token personal en uso, la vista ofrece también **Conectar con OAuth**. (Decidido tras la revisión final: antes borraba ambos, incluido un token de `termia-secreto` que no se estaba usando.)

## Lo que se va

- La parte de GitHub (`gh`), el PR de la rama, el pipeline de la rama y la lista de MRs del repo de la consola.
- `gitlab.hosts` de `config.json`: con una vista global, solo se habla con gitlab.com. `gitlab.secreto` se mantiene y se agrega `gitlab.aplicacion`.

## Enfoques considerados

- **OAuth con PKCE y retorno a 127.0.0.1 (elegido):** un clic en Conectar y uno en Authorize; TermIA renueva sola. Es lo que el usuario pidió al principio, y puede registrar la aplicación en su cuenta.
- **Token personal pegado en un campo:** se diseñó primero, cuando parecía que no se podía registrar la aplicación. Queda solo el respaldo por `termia-secreto`, sin campo en la vista.
- **Device authorization grant:** no necesita servidor local, pero obliga a copiar un código a mano.

## Fuera de alcance

- Otras cosas de GitLab (MRs para revisar, pipelines, issues): vendrán después.
- GitLab autoalojado.

## Pruebas

- Unitarias: PKCE y URL de autorización, el servidor de retorno (`state` distinto, `error`, vencimiento), cambio de código y renovación de tokens, lista de MRs y usuario, guardado por la entrada estándar (nunca como argumento), errores 401 y de red con mensajes fijos, caché.
- De punta a punta, con un GitLab falso (`TERMIA_GITLAB_BASE`, que atiende `/oauth/token`, `/oauth/revoke` y `/api/v4`), un `security` falso (`TERMIA_SECURITY_BIN`) y otro puerto de retorno (`TERMIA_GITLAB_CALLBACK_PORT`): Conectar, simular la vuelta del navegador al `/callback`, ver la lista, abrir un MR y desconectar.
