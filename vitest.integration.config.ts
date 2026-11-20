import { defineConfig } from 'vitest/config'

// Corre dentro de Electron con ELECTRON_RUN_AS_NODE=1, para que node-pty use el
// binario compilado para Electron.
export default defineConfig({
  test: {
    include: ['tests/integration/**/*.test.ts'],
    environment: 'node',
    pool: 'forks',
    testTimeout: 20_000
  }
})
