import { test, expect } from '@playwright/test'
import { closeApp, launchApp } from './helpers'

test('abre la ventana de TermIA sin acceso a Node', async () => {
  const { app, win } = await launchApp()
  expect(await win.title()).toBe('TermIA')
  expect(await win.evaluate(() => typeof (window as any).require)).toBe('undefined')
  expect(await win.evaluate(() => typeof (window as any).process)).toBe('undefined')
  expect(await win.evaluate(() => typeof (window as any).termia)).toBe('object')
  await closeApp(app)
})
