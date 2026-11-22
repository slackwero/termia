import { test, expect } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ACTIVE_ROWS, closeApp, launchApp, typeInConsole } from './helpers'

const ID = '0b1f2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'

test('la vista Sesiones lista las del proyecto y un clic retoma la sesión en una pestaña nueva', async () => {
  const { app, win } = await launchApp({
    prepare: ({ home }) => {
      const proj = join(home, 'proj')
      mkdirSync(proj)
      const dir = join(home, '.claude', 'projects', proj.replace(/[^a-zA-Z0-9]/g, '-'))
      mkdirSync(dir, { recursive: true })
      const lines = [
        JSON.stringify({ type: 'ai-title', aiTitle: 'Arreglar el login', sessionId: ID }),
        JSON.stringify({ type: 'user', cwd: proj, gitBranch: 'main', sessionId: ID })
      ]
      writeFileSync(join(dir, `${ID}.jsonl`), lines.join('\n') + '\n')
    }
  })
  await expect(win.locator(ACTIVE_ROWS)).toBeVisible()
  await typeInConsole(win, 'cd ~/proj\n')
  await expect(win.locator('[data-testid="tab"][data-active="true"]')).toContainText('proj')

  await win.getByRole('button', { name: 'Sesiones de Claude Code' }).click()
  const row = win.locator('[data-testid="view-sessions"] [data-testid="session"]')
  await expect(row).toHaveCount(1)
  await expect(row).toContainText('Arreglar el login')

  await row.click()
  await expect(win.locator('[data-testid="tab"]')).toHaveCount(2)
  await expect(win.locator(ACTIVE_ROWS)).toContainText(`claude --resume ${ID}`)
  await closeApp(app)
})
