import { Menu, type MenuItemConstructorOptions } from 'electron'
import type { MenuAction } from '../shared/types'

// El menú de la app. Cada atajo de teclado es un ítem del menú: así aparece
// donde macOS lo muestra y la acción llega a la interfaz por un solo camino.
// Copiar y pegar usan los roles nativos: xterm.js atiende esos eventos y
// respeta el pegado entre corchetes.
export function buildAppMenu(send: (action: MenuAction) => void, opts: { isPackaged: boolean }): Menu {
  const item = (id: string, label: string, accelerator: string, action: MenuAction): MenuItemConstructorOptions => ({
    id,
    label,
    accelerator,
    click: () => send(action)
  })

  const goTo = Array.from({ length: 9 }, (_, i) =>
    item(`go-to-${i + 1}`, `Consola ${i + 1}`, `CmdOrCtrl+${i + 1}`, { type: 'goToTab', index: i })
  )

  const devItems: MenuItemConstructorOptions[] = opts.isPackaged
    ? []
    : [{ type: 'separator' }, { role: 'toggleDevTools', label: 'Herramientas de desarrollo' }]

  const template: MenuItemConstructorOptions[] = [
    {
      label: 'TermIA',
      submenu: [
        { role: 'about', label: 'Acerca de TermIA' },
        { type: 'separator' },
        { role: 'hide', label: 'Ocultar TermIA' },
        { role: 'hideOthers', label: 'Ocultar otras' },
        { role: 'unhide', label: 'Mostrar todas' },
        { type: 'separator' },
        { role: 'quit', label: 'Salir de TermIA' }
      ]
    },
    {
      label: 'Consola',
      submenu: [
        item('new-console', 'Nueva consola', 'CmdOrCtrl+T', { type: 'newConsole' }),
        item('close-console', 'Cerrar consola', 'CmdOrCtrl+W', { type: 'closeConsole' }),
        { type: 'separator' },
        item('clear', 'Limpiar', 'CmdOrCtrl+K', { type: 'clear' }),
        item('explain-error', 'Explicar el último error', 'CmdOrCtrl+Shift+E', { type: 'explainError' }),
        { type: 'separator' },
        item('prev-tab', 'Consola anterior', 'CmdOrCtrl+Shift+[', { type: 'prevTab' }),
        item('next-tab', 'Consola siguiente', 'CmdOrCtrl+Shift+]', { type: 'nextTab' }),
        { label: 'Ir a la consola', submenu: goTo }
      ]
    },
    {
      label: 'Editar',
      submenu: [
        { role: 'undo', label: 'Deshacer' },
        { role: 'redo', label: 'Rehacer' },
        { type: 'separator' },
        { role: 'cut', label: 'Cortar' },
        { id: 'copy', role: 'copy', label: 'Copiar' },
        { id: 'paste', role: 'paste', label: 'Pegar' },
        { role: 'selectAll', label: 'Seleccionar todo' }
      ]
    },
    {
      label: 'Ver',
      submenu: [
        item('toggle-sidebar', 'Mostrar u ocultar la barra lateral', 'CmdOrCtrl+B', { type: 'toggleSidebar' }),
        ...devItems
      ]
    },
    { role: 'windowMenu', label: 'Ventana' }
  ]

  return Menu.buildFromTemplate(template)
}
