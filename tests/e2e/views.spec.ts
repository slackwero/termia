import { test, expect } from '@playwright/test'
import { clickMenu, closeApp, launchApp } from './helpers'

const buttons = '[data-testid="activity-bar"] button'
const rows = '[data-testid="view-consoles"] [data-testid="console-row"]'

test('todos los botones de la barra de actividad están habilitados', async () => {
  const { app, win } = await launchApp()
  const all = win.locator(buttons)
  await expect(all).toHaveCount(6)
  for (let i = 0; i < 6; i++) await expect(all.nth(i)).toBeEnabled()
  await closeApp(app)
})

test('la vista Consolas abiertas lista las consolas y activa la que se toca', async () => {
  const { app, win } = await launchApp()
  await expect(win.locator('[data-testid="tab"]')).toHaveCount(1)
  await win.getByRole('button', { name: 'Consolas abiertas' }).click()
  await expect(win.locator('[data-testid="view-consoles"]')).toBeVisible()
  await expect(win.locator(rows)).toHaveCount(1)

  await clickMenu(app, 'new-console')
  await expect(win.locator('[data-testid="tab"]')).toHaveCount(2)
  await expect(win.locator(rows)).toHaveCount(2)
  await expect(win.locator('[data-testid="tab"]').nth(1)).toHaveAttribute('data-active', 'true')

  await win.locator(rows).first().click()
  await expect(win.locator('[data-testid="tab"]').first()).toHaveAttribute('data-active', 'true')

  await win.getByRole('button', { name: 'Rutas' }).click()
  await expect(win.locator('[data-testid="view-routes"]')).toBeVisible()
  await expect(win.locator('[data-testid="view-consoles"]')).toHaveCount(0)
  await closeApp(app)
})

test('las vistas que faltan dicen «Próximamente»', async () => {
  const { app, win } = await launchApp()
  await win.getByRole('button', { name: 'Merge requests' }).click()
  await expect(win.locator('[data-testid="view-mrs"]')).toContainText('Próximamente')
  await closeApp(app)
})
