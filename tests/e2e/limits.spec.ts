import { test, expect } from '@playwright/test'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { closeApp, launchApp } from './helpers'

const statusline = (five: number, seven: number) =>
  JSON.stringify({ rate_limits: { five_hour: { used_percentage: five }, seven_day: { used_percentage: seven } } })

test('la barra superior muestra los límites de Claude', async () => {
  const { app, win } = await launchApp({
    prepare: ({ userData }) => writeFileSync(join(userData, 'claude-statusline.json'), statusline(42, 18))
  })
  const limits = win.locator('[data-testid="limits"]')
  await expect(limits).toContainText('42 %')
  await expect(limits).toContainText('18 %')
  // La mascota de Claude Code en vez de la palabra, y la antigüedad del dato solo al pasar el mouse.
  await expect(limits.getByRole('img', { name: 'Claude' })).toBeVisible()
  await expect(limits).not.toContainText('Claude')
  await expect(limits).not.toContainText('dato de')
  await expect(limits).toHaveAttribute('title', 'Límites de Claude, dato de hace un momento')
  await closeApp(app)
})

test('los límites reciben el mouse aunque estén en la barra para arrastrar', async () => {
  const { app, win } = await launchApp()
  const region = await win
    .locator('[data-testid="limits"]')
    .evaluate((el) => getComputedStyle(el).getPropertyValue('-webkit-app-region'))
  expect(region).toBe('no-drag')
  await closeApp(app)
})

test('los límites se actualizan cuando cambia el archivo', async () => {
  const { app, win, userData } = await launchApp()
  const limits = win.locator('[data-testid="limits"]')
  await expect(limits).toContainText('sin dato')
  writeFileSync(join(userData, 'claude-statusline.json'), statusline(55.4, 20))
  await expect(limits).toContainText('55 %', { timeout: 12_000 })
  await closeApp(app)
})
