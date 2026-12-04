// Hook beforePack de electron-builder: corre después de que electron-builder
// recompila lo nativo y antes de que copie node_modules a la app.
//
// node-pty se compila en la Mac de quien arma TermIA (postinstall), y el
// enlazador deja en sus binarios la información de depuración con rutas
// absolutas: el usuario de macOS y la carpeta del proyecto. `strip -S` quita
// solo esa información; los símbolos que Node usa para cargar el módulo quedan.
// Cambiar el binario invalida su firma ad-hoc, así que se vuelve a firmar: en
// Apple Silicon, macOS no carga código sin firma (tampoco en `npm run dev`, que
// usa estos mismos archivos).
//
// Los prebuilds de node-pty (prebuilds/) vienen compilados por su autor y no se
// tocan. La prueba empaquetada «la app instalable no guarda rutas de la Mac
// donde se compiló» (tests/packaged/fuses.spec.ts) revisa la app entera.
const { execFileSync } = require('node:child_process')
const { closeSync, existsSync, openSync, readdirSync, readFileSync, readSync } = require('node:fs')
const { homedir } = require('node:os')
const { join } = require('node:path')

const NODE_PTY = join(__dirname, '..', 'node_modules', 'node-pty')

// Las cabeceras Mach-O de 64 bits y universales, en los dos órdenes de bytes.
const MACH_O = new Set([0xfeedfacf, 0xcffaedfe, 0xcafebabe, 0xbebafeca])

function esMachO(ruta) {
  const cabecera = Buffer.alloc(4)
  const fd = openSync(ruta, 'r')
  try {
    return readSync(fd, cabecera, 0, 4, 0) === 4 && MACH_O.has(cabecera.readUInt32BE(0))
  } finally {
    closeSync(fd)
  }
}

// Los binarios compilados en esta Mac: build/Release (sin entrar a obj.target,
// que electron-builder no copia) y bin/<plataforma>-<arquitectura>-<abi>.
function binariosCompilados() {
  const encontrados = []
  const release = join(NODE_PTY, 'build', 'Release')
  if (existsSync(release)) {
    for (const entry of readdirSync(release, { withFileTypes: true })) {
      if (entry.isFile()) encontrados.push(join(release, entry.name))
    }
  }
  const recorrer = (dir) => {
    if (!existsSync(dir)) return
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const ruta = join(dir, entry.name)
      if (entry.isDirectory()) recorrer(ruta)
      else if (entry.isFile()) encontrados.push(ruta)
    }
  }
  recorrer(join(NODE_PTY, 'bin'))
  return encontrados.filter(esMachO)
}

exports.default = async function quitarRutasDeCompilacion(context) {
  if (context.electronPlatformName !== 'darwin') return
  const casa = homedir()
  for (const binario of binariosCompilados()) {
    execFileSync('/usr/bin/strip', ['-S', binario])
    execFileSync('/usr/bin/codesign', ['--force', '--sign', '-', binario], { stdio: 'ignore' })
    if (readFileSync(binario).includes(casa)) {
      throw new Error(`[quitar-rutas] ${binario} sigue guardando la ruta de esta Mac después de strip -S.`)
    }
    console.log(`[quitar-rutas] sin rutas de compilación: ${binario.slice(NODE_PTY.length + 1)}`)
  }
}
