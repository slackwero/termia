import { describe, expect, it, vi } from 'vitest'
import { openConsoleFolder, type OpenFolderDeps } from '../../src/main/pty/openFolder'

function deps(over: Partial<OpenFolderDeps> = {}): OpenFolderDeps {
  return {
    shellPid: () => 42,
    shellCwd: async () => '/Users/yo/proyecto',
    isBundle: async () => false,
    open: vi.fn(async () => ''),
    reveal: vi.fn(),
    ...over
  }
}

describe('openConsoleFolder', () => {
  it('abre en el Finder la carpeta real de la shell de esa consola', async () => {
    const d = deps()
    await openConsoleFolder(d, 'c1')
    expect(d.open).toHaveBeenCalledWith('/Users/yo/proyecto')
    expect(d.reveal).not.toHaveBeenCalled()
  })

  it('pregunta la carpeta al pid de la shell de esa consola', async () => {
    const shellCwd = vi.fn(async () => '/tmp/x')
    const d = deps({ shellPid: (id) => (id === 'c7' ? 77 : undefined), shellCwd })
    await openConsoleFolder(d, 'c7')
    expect(shellCwd).toHaveBeenCalledWith(77)
  })

  it('una carpeta que es una app (Contents/Info.plist) se muestra seleccionada, no se abre', async () => {
    // Abrir una .app la lanzaría: el Finder la muestra en su carpeta.
    const d = deps({ shellCwd: async () => '/Applications/Algo.app', isBundle: async () => true })
    await openConsoleFolder(d, 'c1')
    expect(d.reveal).toHaveBeenCalledWith('/Applications/Algo.app')
    expect(d.open).not.toHaveBeenCalled()
  })

  it('sin consola viva o sin carpeta no hace nada', async () => {
    const sinConsola = deps({ shellPid: () => undefined })
    await openConsoleFolder(sinConsola, 'nada')
    const sinCarpeta = deps({ shellCwd: async () => null })
    await openConsoleFolder(sinCarpeta, 'c1')
    for (const d of [sinConsola, sinCarpeta]) {
      expect(d.open).not.toHaveBeenCalled()
      expect(d.reveal).not.toHaveBeenCalled()
    }
  })

  it('si el Finder no puede abrirla, lo cuenta en el registro sin lanzar', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      await openConsoleFolder(deps({ open: async () => 'no existe' }), 'c1')
      expect(error).toHaveBeenCalledWith('[consolas] abrir en el Finder:', 'no existe')
    } finally {
      error.mockRestore()
    }
  })
})
