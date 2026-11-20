import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 30_000,
  expect: { timeout: 5_000 },
  // Cada acción con su propio límite: si algo se cuelga, el error dice dónde.
  use: { actionTimeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  reporter: 'list'
})
