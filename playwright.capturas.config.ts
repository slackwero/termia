import { defineConfig } from '@playwright/test'

// Las capturas del README: no son pruebas, se corren a mano con
// `npx playwright test -c playwright.capturas.config.ts` después de `npm run build`.
export default defineConfig({
  testDir: 'tests/capturas',
  timeout: 90_000,
  expect: { timeout: 10_000 },
  workers: 1,
  reporter: 'list'
})
