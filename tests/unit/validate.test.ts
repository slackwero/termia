import { describe, expect, it } from 'vitest'
import {
  asSettingsPatch,
  asMusicCommandRequest,
  asMusicSeekRequest,
  asAbsolutePath,
  asEditorText,
  asOptionalHash,
  asRelPath,
  asRootPath,
  asSearchRequest,
  asWatchSet,
  asFreshOptions,
  asGitlabId,
  asOverviewOptions,
  asProjectPath,
  asClaudeNotice,
  asConsoleId,
  asDimension,
  asExplainRequest,
  asClipboardText,
  asExternalUrl,
  asFavoritePatch,
  asColorChoice,
  asPathList,
  asPtyBytes,
  asPtyInput,
  asSpawnRequest,
  asLayoutReport,
  InvalidInputError,
  isConsoleId
} from '../../src/main/validate'

describe('validadores de IPC', () => {
  it('asDimension acepta enteros de 1 a 1000', () => {
    expect(asDimension(80)).toBe(80)
    expect(() => asDimension(0)).toThrow()
    expect(() => asDimension(1.5)).toThrow()
    expect(() => asDimension(1001)).toThrow()
    expect(() => asDimension('80')).toThrow()
  })
  it('asAbsolutePath rechaza rutas relativas y caracteres de control', () => {
    expect(asAbsolutePath('/Users/ana/año')).toBe('/Users/ana/año')
    expect(() => asAbsolutePath('rel')).toThrow()
    expect(() => asAbsolutePath('/a\nb')).toThrow()
    expect(() => asAbsolutePath(42)).toThrow()
  })
  it('isConsoleId exige un UUID v4', () => {
    expect(isConsoleId('no-uuid')).toBe(false)
    expect(isConsoleId('3b241101-e2bb-4255-8caf-4136c566a962')).toBe(true)
    expect(() => asConsoleId('x')).toThrow()
  })
  it('asPtyInput acepta texto de hasta 1 000 000 de caracteres', () => {
    expect(asPtyInput('ls\r')).toBe('ls\r')
    expect(() => asPtyInput('x'.repeat(1_000_001))).toThrow()
    expect(() => asPtyInput({})).toThrow()
  })
  it('asExternalUrl solo deja abrir http y https', () => {
    expect(asExternalUrl('https://xtermjs.org/')).toBe('https://xtermjs.org/')
    expect(asExternalUrl('http://localhost:5173/a')).toBe('http://localhost:5173/a')
    expect(() => asExternalUrl('file:///etc/passwd')).toThrow()
    expect(() => asExternalUrl('javascript:alert(1)')).toThrow()
    expect(() => asExternalUrl('x-apple.systempreferences:')).toThrow()
    expect(() => asExternalUrl('no es url')).toThrow()
    expect(() => asExternalUrl(`https://a.com/${'x'.repeat(3000)}`)).toThrow()
  })
  it('asPtyBytes acepta bytes de hasta 1 MB', () => {
    expect(Array.from(asPtyBytes(new Uint8Array([1, 2])))).toEqual([1, 2])
    expect(() => asPtyBytes('texto')).toThrow()
    expect(() => asPtyBytes(new Uint8Array(1_000_001))).toThrow()
  })
  it('asColorChoice acepta un color de la paleta o null', () => {
    expect(asColorChoice('#F78FB3')).toBe('#F78FB3')
    expect(asColorChoice(null)).toBeNull()
    expect(() => asColorChoice('#000000')).toThrow(InvalidInputError)
    expect(() => asColorChoice(undefined)).toThrow(InvalidInputError)
  })

  it('asFavoritePatch valida nombre y color', () => {
    expect(asFavoritePatch({ name: ' Demo ', color: '#C792EA' })).toEqual({ name: 'Demo', color: '#C792EA' })
    expect(asFavoritePatch({ name: null, color: null })).toEqual({ name: null, color: null })
    expect(asFavoritePatch({})).toEqual({})
    expect(() => asFavoritePatch({ color: '#000000' })).toThrow()
    expect(() => asFavoritePatch({ name: 'x'.repeat(81) })).toThrow()
    expect(() => asFavoritePatch({ name: 'a\nb' })).toThrow()
    expect(() => asFavoritePatch(null)).toThrow()
  })
  it('asPathList acepta hasta 200 rutas absolutas', () => {
    expect(asPathList(['/a', '/b'])).toEqual(['/a', '/b'])
    expect(() => asPathList(['rel'])).toThrow()
    expect(() => asPathList(Array.from({ length: 201 }, (_, i) => `/p${i}`))).toThrow()
    expect(() => asPathList('/a')).toThrow()
  })
  it('asSpawnRequest valida tamaño y carpeta', () => {
    expect(asSpawnRequest({ cols: 80, rows: 24 })).toEqual({ cols: 80, rows: 24 })
    expect(asSpawnRequest({ cols: 80, rows: 24, cwd: '/tmp' })).toEqual({ cols: 80, rows: 24, cwd: '/tmp' })
    expect(() => asSpawnRequest({ cols: 80, rows: 24, cwd: 'tmp' })).toThrow()
    expect(() => asSpawnRequest(null)).toThrow()
  })
})

describe('asClaudeNotice', () => {
  const id = '3f2b8c1e-4a5d-4e6f-9a7b-1c2d3e4f5a6b'
  const ok = { consoleId: id, alert: 'blocked', title: 'Claude te necesita · x', body: 'Pide permiso' }
  it('acepta un pedido válido', () => {
    expect(asClaudeNotice(ok)).toEqual(ok)
  })
  it('rechaza un tipo desconocido, un id inválido o textos que no son texto', () => {
    expect(() => asClaudeNotice({ ...ok, alert: 'otro' })).toThrow()
    expect(() => asClaudeNotice({ ...ok, consoleId: 'x' })).toThrow()
    expect(() => asClaudeNotice({ ...ok, title: 3 })).toThrow()
    expect(() => asClaudeNotice(null)).toThrow()
  })
  it('limpia caracteres de control y corta los textos', () => {
    expect(asClaudeNotice({ ...ok, body: 'a\x1bb' }).body).toBe('ab')
    expect(asClaudeNotice({ ...ok, title: 't'.repeat(500) }).title).toHaveLength(160)
    expect(asClaudeNotice({ ...ok, body: 'b'.repeat(900) }).body).toHaveLength(400)
  })

  it('asExplainRequest valida cada campo', () => {
    const ok = { commandLine: 'ls', exitCode: 2, cwd: '/tmp', output: 'x' }
    expect(asExplainRequest(ok)).toEqual(ok)
    expect(asExplainRequest({ ...ok, cwd: null }).cwd).toBeNull()
    expect(() => asExplainRequest({ ...ok, exitCode: 1.5 })).toThrow()
    expect(() => asExplainRequest({ ...ok, exitCode: '1' })).toThrow()
    expect(() => asExplainRequest({ ...ok, commandLine: 'a'.repeat(4001) })).toThrow()
    expect(() => asExplainRequest({ ...ok, output: 'a'.repeat(20001) })).toThrow()
    expect(() => asExplainRequest({ ...ok, cwd: 'relativa' })).toThrow()
    expect(() => asExplainRequest(null)).toThrow()
  })
})

describe('asClipboardText', () => {
  it('deja pasar texto de hasta 100 000 caracteres y rechaza el resto', () => {
    expect(asClipboardText('hola')).toBe('hola')
    expect(asClipboardText('a'.repeat(100_000))).toHaveLength(100_000)
    expect(() => asClipboardText('a'.repeat(100_001))).toThrow()
    expect(() => asClipboardText(5)).toThrow()
  })
})

describe('asFreshOptions', () => {
  it('acepta nada o un objeto con fresh booleano', () => {
    expect(asFreshOptions(undefined)).toEqual({})
    expect(asFreshOptions({ fresh: true })).toEqual({ fresh: true })
    expect(asFreshOptions({})).toEqual({})
  })
  it('rechaza lo demás', () => {
    expect(() => asFreshOptions('x')).toThrow()
    expect(() => asFreshOptions(null)).toThrow()
    expect(() => asFreshOptions({ fresh: 1 })).toThrow()
  })
})

describe('asContainerName', () => {
  it('acepta nombres de contenedor de Docker y rechaza el resto', async () => {
    const { asContainerName } = await import('../../src/main/validate')
    expect(asContainerName('app-web-1')).toBe('app-web-1')
    expect(asContainerName('db_1.x')).toBe('db_1.x')
    for (const bad of ['', '-x', '.x', 'a b', 'a;b', 'a\nb', 'a'.repeat(129), 5, null]) expect(() => asContainerName(bad)).toThrow()
  })

  it('asRelPath rechaza el byte nulo, lo que no es texto y las rutas enormes', () => {
    expect(asRelPath('src/a.ts')).toBe('src/a.ts')
    expect(asRelPath('')).toBe('')
    expect(() => asRelPath('a\0b')).toThrow(InvalidInputError)
    expect(() => asRelPath(5)).toThrow(InvalidInputError)
    expect(() => asRelPath('a'.repeat(4097))).toThrow(InvalidInputError)
  })
  it('asRootPath se comporta como asAbsolutePath', () => {
    expect(asRootPath('/p')).toBe('/p')
    expect(() => asRootPath('p')).toThrow(InvalidInputError)
  })
  it('asEditorText acepta hasta 2 MB y rechaza un byte más', () => {
    expect(asEditorText('a'.repeat(2 * 1024 * 1024))).toHaveLength(2 * 1024 * 1024)
    expect(() => asEditorText('a'.repeat(2 * 1024 * 1024 + 1))).toThrow(InvalidInputError)
    expect(() => asEditorText(3)).toThrow(InvalidInputError)
  })
  it('asEditorText mide bytes, no caracteres: menos de 2 M unidades con más de 2 MB se rechaza', () => {
    // 'ñ' es una unidad de UTF-16 y dos bytes de UTF-8: 1,5 M unidades son 3 MB.
    const enie = 'ñ'.repeat(1_500_000)
    expect(enie.length).toBeLessThan(2 * 1024 * 1024)
    expect(() => asEditorText(enie)).toThrow(InvalidInputError)
    // Y justo en el límite, con caracteres de dos bytes, se acepta.
    expect(asEditorText('ñ'.repeat(1024 * 1024))).toHaveLength(1024 * 1024)
    expect(() => asEditorText('ñ'.repeat(1024 * 1024) + 'a')).toThrow(InvalidInputError)
  })
  it('asOptionalHash acepta null o 64 hex en minúsculas', () => {
    expect(asOptionalHash(null)).toBeNull()
    expect(asOptionalHash('a'.repeat(64))).toBe('a'.repeat(64))
    expect(() => asOptionalHash('abc')).toThrow(InvalidInputError)
    expect(() => asOptionalHash('A'.repeat(64))).toThrow(InvalidInputError)
    expect(() => asOptionalHash(undefined)).toThrow(InvalidInputError)
  })
  it('asWatchSet valida la forma y los límites', () => {
    const h = 'a'.repeat(64)
    expect(asWatchSet({ root: '/p', dirs: ['', 'src'], files: [{ root: '/p', rel: 'a', hash: h }] })).toEqual({
      root: '/p',
      dirs: ['', 'src'],
      files: [{ root: '/p', rel: 'a', hash: h }]
    })
    expect(asWatchSet({ root: null, dirs: [], files: [] }).root).toBeNull()
    expect(() => asWatchSet(null)).toThrow(InvalidInputError)
    expect(() => asWatchSet({ root: '/p', dirs: 'x', files: [] })).toThrow(InvalidInputError)
    expect(() => asWatchSet({ root: '/p', dirs: ['a\0'], files: [] })).toThrow(InvalidInputError)
    expect(() => asWatchSet({ root: '/p', dirs: Array(501).fill('a'), files: [] })).toThrow(InvalidInputError)
    expect(() => asWatchSet({ root: '/p', dirs: [], files: Array(101).fill({ root: '/p', rel: 'a', hash: null }) })).toThrow(
      InvalidInputError
    )
    expect(() => asWatchSet({ root: '/p', dirs: [], files: [{ root: 'p', rel: 'a', hash: null }] })).toThrow(InvalidInputError)
    expect(() => asWatchSet({ root: '/p', dirs: [], files: [{ root: '/p', rel: 'a', hash: 'x' }] })).toThrow(InvalidInputError)
  })
})

describe('asSearchRequest', () => {
  const ok = { root: '/tmp/x', query: '-rf', caseSensitive: false, regex: true }

  it('acepta un pedido válido, también si el texto empieza con guion', () => {
    expect(asSearchRequest(ok)).toEqual(ok)
  })

  it('rechaza raíces, textos y opciones inválidos', () => {
    expect(() => asSearchRequest(null)).toThrow(InvalidInputError)
    expect(() => asSearchRequest({ ...ok, root: 'relativa' })).toThrow(InvalidInputError)
    expect(() => asSearchRequest({ ...ok, query: '' })).toThrow(InvalidInputError)
    expect(() => asSearchRequest({ ...ok, query: 'a'.repeat(1001) })).toThrow(InvalidInputError)
    expect(() => asSearchRequest({ ...ok, query: 'a\nb' })).toThrow(InvalidInputError)
    expect(() => asSearchRequest({ ...ok, query: 'a\0b' })).toThrow(InvalidInputError)
    expect(() => asSearchRequest({ ...ok, regex: 'si' })).toThrow(InvalidInputError)
    expect(() => asSearchRequest({ ...ok, caseSensitive: undefined })).toThrow(InvalidInputError)
  })
})

describe('pedidos de la música', () => {
  it('asMusicCommandRequest acepta solo las apps y los comandos conocidos', () => {
    expect(asMusicCommandRequest({ app: 'spotify', command: 'toggle' })).toEqual({ app: 'spotify', command: 'toggle' })
    expect(() => asMusicCommandRequest({ app: 'safari', command: 'toggle' })).toThrow(InvalidInputError)
    expect(() => asMusicCommandRequest({ app: 'spotify', command: 'volumen' })).toThrow(InvalidInputError)
    expect(() => asMusicCommandRequest(null)).toThrow(InvalidInputError)
  })
  it('asMusicSeekRequest exige una posición entera entre 0 y 24 h y una clave razonable', () => {
    expect(asMusicSeekRequest({ app: 'youtube-music', trackKey: 'k', positionMs: 61400 })).toEqual({ app: 'youtube-music', trackKey: 'k', positionMs: 61400 })
    for (const positionMs of [-1, 1.5, Number.NaN, 86_400_001, '10']) {
      expect(() => asMusicSeekRequest({ app: 'spotify', trackKey: 'k', positionMs })).toThrow(InvalidInputError)
    }
    expect(() => asMusicSeekRequest({ app: 'spotify', trackKey: 'x'.repeat(2001), positionMs: 1 })).toThrow(InvalidInputError)
    expect(() => asMusicSeekRequest({ app: 'spotify', trackKey: 3, positionMs: 1 })).toThrow(InvalidInputError)
  })
})

describe('asSettingsPatch', () => {
  it('acepta claves conocidas con valores válidos, y el inicio de sesión', () => {
    expect(asSettingsPatch({ fontSize: 14 })).toEqual({ fontSize: 14 })
    expect(asSettingsPatch({ openAtLogin: true, trayIcon: false })).toEqual({ openAtLogin: true, trayIcon: false })
  })
  it('rechaza un pedido vacío, valores inválidos y claves desconocidas', () => {
    for (const x of [{}, { fontSize: 9 }, { ruta: '/x' }, { openAtLogin: 'si' }, null, [], 'fontSize']) {
      expect(() => asSettingsPatch(x)).toThrow(InvalidInputError)
    }
  })
})

describe('asLayoutReport', () => {
  const CID = '0b1f2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
  const SID = '1b1f2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
  const consoleTab = (extra: Record<string, unknown> = {}) => ({
    kind: 'console',
    id: CID,
    cwd: '/p',
    name: 'api',
    pinned: false,
    running: true,
    resumeHint: { sessionId: SID, cwd: '/p' },
    active: true,
    ...extra
  })
  const valid = () => ({
    tabs: [consoleTab(), { kind: 'editor', root: '/p', rel: 'a.ts', active: false }, { kind: 'settings', active: false }],
    colors: { '/p': '#F78FB3' }
  })

  it('un informe válido vuelve igual', () => {
    expect(asLayoutReport(valid())).toEqual(valid())
    expect(asLayoutReport({ tabs: [consoleTab({ cwd: null, name: null, resumeHint: null })], colors: {} }).tabs[0]).toMatchObject({ cwd: null })
  })

  it('rechaza lo que no corresponde', () => {
    const bad = [
      null,
      { tabs: Array.from({ length: 201 }, () => ({ kind: 'settings', active: false })), colors: {} },
      { tabs: [consoleTab({ id: 'id-1' })], colors: {} },
      { tabs: [consoleTab({ running: 'sí' })], colors: {} },
      { tabs: [consoleTab({ cwd: 'relativa' })], colors: {} },
      { tabs: [consoleTab({ resumeHint: { sessionId: 'no-es-uuid', cwd: '/p' } })], colors: {} },
      { tabs: [{ kind: 'editor', root: 'r', rel: 'a.ts', active: false }], colors: {} },
      { tabs: [{ kind: 'otra', active: false }], colors: {} },
      { tabs: [], colors: { '/p': '#000000' } }
    ]
    for (const x of bad) expect(() => asLayoutReport(x)).toThrow(InvalidInputError)
  })
})

describe('validadores de GitLab', () => {
  it('asOverviewOptions acepta fresh y expand con rutas absolutas', () => {
    expect(asOverviewOptions(undefined)).toEqual({})
    expect(asOverviewOptions({ fresh: true, expand: ['/u/centro'] })).toEqual({ fresh: true, expand: ['/u/centro'] })
    expect(asOverviewOptions({ regroup: true })).toEqual({ regroup: true })
    expect(() => asOverviewOptions({ regroup: 1 })).toThrow()
    expect(() => asOverviewOptions({ expand: ['relativa'] })).toThrow()
    expect(() => asOverviewOptions({ expand: '/u' })).toThrow()
    expect(() => asOverviewOptions({ expand: Array(51).fill('/u') })).toThrow()
    expect(() => asOverviewOptions({ fresh: 'sí' })).toThrow()
  })

  it('asGitlabId acepta solo enteros positivos', () => {
    expect(asGitlabId(7)).toBe(7)
    for (const bad of [0, -1, 1.5, '7', Number.MAX_SAFE_INTEGER + 1]) expect(() => asGitlabId(bad)).toThrow()
  })

  it('asProjectPath acepta rutas de proyecto', () => {
    expect(asProjectPath('grupo/sub/api')).toBe('grupo/sub/api')
    for (const bad of ['solo', 'g/../x', 'g/con espacio', 3, 'g/' + 'a'.repeat(300)]) expect(() => asProjectPath(bad)).toThrow()
  })
})
