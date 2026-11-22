import { describe, expect, it } from 'vitest'
import { consoleKind } from '../../src/renderer/src/components/consoles/consoleKind'

describe('consoleKind', () => {
  it('una consola con estado de Claude Code es de Claude', () => {
    expect(consoleKind({ claude: { state: 'working' } as never, processName: 'node' })).toBe('claude')
  })

  it('una consola cuyo proceso en primer plano es claude también', () => {
    expect(consoleKind({ claude: null, processName: 'claude' })).toBe('claude')
  })

  it('cualquier otra es una terminal', () => {
    expect(consoleKind({ claude: null, processName: 'zsh' })).toBe('shell')
    expect(consoleKind({ claude: null, processName: null })).toBe('shell')
    expect(consoleKind({ claude: null, processName: 'claude-helper' })).toBe('shell')
  })
})
