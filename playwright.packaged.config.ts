import { defineConfig } from '@playwright/test'

// Prueba la app ya empaquetada (npm run dist), no la compilación de desarrollo.
export default defineConfig({
  testDir: 'tests/packaged',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  workers: 1,
  reporter: 'list'
})
