import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'

// Estructura por defecto de electron-vite: src/main, src/preload y src/renderer.
// Desde la versión 5, las dependencias del proceso principal y del preload
// quedan fuera del paquete por defecto.
export default defineConfig({
  main: {},
  preload: {},
  renderer: {
    plugins: [react()]
  }
})
