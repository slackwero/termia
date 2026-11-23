import { describe, expect, it } from 'vitest'
import { parseRgJson } from '../../src/main/search/rgJson'

function match(path: string, line: number, text: string, subs: Array<[string, number, number]>): string {
  return JSON.stringify({
    type: 'match',
    data: {
      path: { text: path },
      lines: { text },
      line_number: line,
      absolute_offset: 0,
      submatches: subs.map(([m, start, end]) => ({ match: { text: m }, start, end }))
    }
  })
}

describe('parseRgJson', () => {
  it('agrupa por archivo, quita ./ y el salto de línea', () => {
    const r = parseRgJson([match('./src/a.ts', 3, 'hola mundo\n', [['mundo', 5, 10]])], 2000)
    expect(r).toEqual({
      files: [{ rel: 'src/a.ts', matches: [{ line: 3, text: 'hola mundo', ranges: [[5, 10]], rangeColumns: [[5, 10]], hits: 1, columns: [5, 10] }] }],
      total: 1,
      truncated: false
    })
  })

  it('convierte los offsets en bytes de UTF-8 a índices de JS tras los acentos', () => {
    // «ñandú café»: ñ y ú y é ocupan 2 bytes cada una.
    const texto = 'ñandú café\n'
    const bytesCafe = Buffer.byteLength('ñandú ')
    const r = parseRgJson([match('./a.txt', 1, texto, [['café', bytesCafe, bytesCafe + Buffer.byteLength('café')]])], 2000)
    const m = r.files[0]!.matches[0]!
    expect(m.ranges).toEqual([[6, 10]])
    expect(m.text.slice(m.ranges[0]![0], m.ranges[0]![1])).toBe('café')
  })

  it('cuenta las emojis (pares sustitutos) como dos unidades de JS', () => {
    const texto = '😀 ok\n'
    const ini = Buffer.byteLength('😀 ')
    const r = parseRgJson([match('./a.txt', 1, texto, [['ok', ini, ini + 2]])], 2000)
    expect(r.files[0]!.matches[0]!.ranges).toEqual([[3, 5]])
  })

  it('con 2001 coincidencias queda truncado y el total las cuenta', () => {
    const lineas = Array.from({ length: 2001 }, (_, i) => match('./a.txt', i + 1, 'x\n', [['x', 0, 1]]))
    const r = parseRgJson(lineas, 2000)
    expect(r.truncated).toBe(true)
    expect(r.total).toBeGreaterThanOrEqual(2001)
    expect(r.files[0]!.matches).toHaveLength(2000)
  })

  it('el tope cuenta coincidencias, no líneas: 1500 líneas con dos cada una dejan 2000 exactas', () => {
    const lineas = Array.from({ length: 1500 }, (_, i) => match('./a.txt', i + 1, 'x x\n', [['x', 0, 1], ['x', 2, 3]]))
    const r = parseRgJson(lineas, 2000)
    expect(r.truncated).toBe(true)
    expect(r.total).toBe(3000)
    const matches = r.files[0]!.matches
    expect(matches).toHaveLength(1000)
    expect(matches.reduce((n, m) => n + m.hits, 0)).toBe(2000)
  })

  it('la línea que cruza el tope conserva solo las coincidencias que caben', () => {
    const lineas = Array.from({ length: 1999 }, (_, i) => match('./a.txt', i + 1, 'x\n', [['x', 0, 1]]))
    lineas.push(match('./b.txt', 1, 'x x x\n', [['x', 0, 1], ['x', 2, 3], ['x', 4, 5]]))
    const r = parseRgJson(lineas, 2000)
    expect(r.truncated).toBe(true)
    expect(r.total).toBe(2002)
    const ultima = r.files[1]!.matches[0]!
    expect(ultima.hits).toBe(1)
    expect(ultima.ranges).toEqual([[0, 1]])
  })

  it('cada línea dice cuántas coincidencias tiene, aunque el recorte deje ver menos', () => {
    const texto = 'AGUJA' + 'b'.repeat(4000) + 'AGUJA'
    const r = parseRgJson([match('./a.txt', 1, texto, [['AGUJA', 0, 5], ['AGUJA', 4005, 4010]])], 2000)
    const m = r.files[0]!.matches[0]!
    expect(m.ranges).toHaveLength(1)
    expect(m.hits).toBe(2)
  })

  it('recorta una línea de 5000 caracteres alrededor de la coincidencia', () => {
    const texto = 'a'.repeat(2500) + 'AGUJA' + 'b'.repeat(2495)
    const r = parseRgJson([match('./a.txt', 1, texto + '\n', [['AGUJA', 2500, 2505]])], 2000)
    const m = r.files[0]!.matches[0]!
    expect(m.text.length).toBeLessThanOrEqual(310)
    expect(m.text.startsWith('…')).toBe(true)
    expect(m.text.endsWith('…')).toBe(true)
    expect(m.text.slice(m.ranges[0]![0], m.ranges[0]![1])).toBe('AGUJA')
  })

  it('la coincidencia lleva sus columnas en la línea completa, aunque el texto mostrado esté recortado', () => {
    // 5001 caracteres con la aguja en 4000–4005: el texto mostrado empieza mucho después.
    const texto = 'a'.repeat(4000) + 'AGUJA' + 'b'.repeat(996)
    const r = parseRgJson([match('./a.txt', 1, texto + '\n', [['AGUJA', 4000, 4005]])], 2000)
    const m = r.files[0]!.matches[0]!
    expect(m.text.slice(m.ranges[0]![0], m.ranges[0]![1])).toBe('AGUJA')
    expect(m.ranges[0]![0]).toBeLessThan(100)
    expect(m.columns).toEqual([4000, 4005])
  })

  it('las columnas se cuentan en unidades de JS, no en bytes', () => {
    const texto = 'ñandú café\n'
    const ini = Buffer.byteLength('ñandú ')
    const r = parseRgJson([match('./a.txt', 1, texto, [['café', ini, ini + Buffer.byteLength('café')]])], 2000)
    expect(r.files[0]!.matches[0]!.columns).toEqual([6, 10])
  })

  it('si la primera coincidencia es vacía, las columnas son las de la primera que no lo es', () => {
    const r = parseRgJson([match('./a.txt', 1, 'xx abc\n', [['', 0, 0], ['abc', 3, 6]])], 2000)
    expect(r.files[0]!.matches[0]!.columns).toEqual([3, 6])
  })

  it('recorta sin puntos suspensivos al inicio si la coincidencia está al principio', () => {
    const texto = 'AGUJA' + 'b'.repeat(4995)
    const r = parseRgJson([match('./a.txt', 1, texto, [['AGUJA', 0, 5]])], 2000)
    const m = r.files[0]!.matches[0]!
    expect(m.text.startsWith('…')).toBe(false)
    expect(m.text.endsWith('…')).toBe(true)
    expect(m.ranges).toEqual([[0, 5]])
  })

  it('descarta los rangos que quedan fuera del recorte', () => {
    const texto = 'AGUJA' + 'b'.repeat(4000) + 'AGUJA'
    const r = parseRgJson([match('./a.txt', 1, texto, [['AGUJA', 0, 5], ['AGUJA', 4005, 4010]])], 2000)
    expect(r.files[0]!.matches[0]!.ranges).toEqual([[0, 5]])
  })

  it('ignora eventos que no son coincidencias y líneas cortadas o inválidas', () => {
    const r = parseRgJson(
      [
        '{"type":"begin","data":{"path":{"text":"./a"}}}',
        match('./a', 1, 'x\n', [['x', 0, 1]]),
        '{"type":"end","data":{}}',
        '{"type":"match","data":{"path":'
      ],
      2000
    )
    expect(r.total).toBe(1)
  })

  it('lee rutas y líneas que rg entrega en base64 por no ser UTF-8', () => {
    const linea = JSON.stringify({
      type: 'match',
      data: {
        path: { bytes: Buffer.from('./raro.txt').toString('base64') },
        lines: { bytes: Buffer.from('hola\n').toString('base64') },
        line_number: 2,
        submatches: [{ match: { text: 'hola' }, start: 0, end: 4 }]
      }
    })
    const r = parseRgJson([linea], 2000)
    expect(r.files[0]!.rel).toBe('raro.txt')
    expect(r.files[0]!.matches[0]!.text).toBe('hola')
  })

  it('calcula bien los rangos de una línea que no es UTF-8 (Latin-1) con un byte inválido antes', () => {
    // «café y más café ok» en Latin-1: cada é/á es un solo byte (0xe9, 0xe1), inválido en UTF-8.
    const bytes = Buffer.from('caf\xe9 y m\xe1s caf\xe9 ok\n', 'latin1')
    const ini = bytes.indexOf(Buffer.from('ok'))
    expect(bytes.subarray(ini, ini + 2).toString('latin1')).toBe('ok')
    const linea = JSON.stringify({
      type: 'match',
      data: {
        path: { text: './latin1.txt' },
        lines: { bytes: bytes.toString('base64') },
        line_number: 1,
        submatches: [{ match: { text: 'ok' }, start: ini, end: ini + 2 }]
      }
    })
    const m = parseRgJson([linea], 2000).files[0]!.matches[0]!
    expect(m.text.slice(m.ranges[0]![0], m.ranges[0]![1])).toBe('ok')
  })

  it('procesa en tiempo acotado una línea de 500 KB con decenas de miles de coincidencias', () => {
    const texto = 'ab'.repeat(250_000)
    const subs = Array.from({ length: 125_000 }, (_, i) => ({ match: { text: 'a' }, start: i * 4 > 0 ? i * 2 : 0, end: i * 2 + 1 }))
    const linea = JSON.stringify({
      type: 'match',
      data: { path: { text: './grande.txt' }, lines: { text: texto + '\n' }, line_number: 1, submatches: subs }
    })
    const t0 = performance.now()
    const r = parseRgJson([linea], 2000)
    const ms = performance.now() - t0
    // El tope cuenta coincidencias: la línea las trae todas, se guardan 2000.
    expect(r.total).toBe(125_000)
    expect(r.files[0]!.matches[0]!.hits).toBe(2000)
    expect(ms).toBeLessThan(1000)
  })

  describe('solo procesa el tramo visible y da lo mismo que procesar la línea entera', () => {
    // El algoritmo anterior, que decodificaba la línea entera: sirve de referencia.
    function referencia(buf: Buffer, subs: Array<{ start: number; end: number }>): { text: string; ranges: Array<[number, number]> } {
      const cortes = [...new Set(subs.flatMap((x) => [x.start, x.end]).map((o) => Math.max(0, Math.min(o, buf.length))))].sort((a, b) => a - b)
      const index = new Map<number, number>()
      let text = ''
      let prev = 0
      for (const c of cortes) {
        text += buf.toString('utf8', prev, c)
        index.set(c, text.length)
        prev = c
      }
      text += buf.toString('utf8', prev)
      const clean = text.replace(/\r?\n$/, '')
      const ranges: Array<[number, number]> = []
      for (const sm of subs) {
        const a = index.get(Math.max(0, Math.min(sm.start, buf.length))) ?? 0
        const b = index.get(Math.max(0, Math.min(sm.end, buf.length))) ?? 0
        if (a < clean.length) ranges.push([a, Math.min(b, clean.length)])
      }
      if (clean.length <= 300) return { text: clean, ranges }
      const first = ranges[0]?.[0] ?? 0
      const from = Math.max(0, Math.min(first - 80, clean.length - 300))
      const to = Math.min(clean.length, from + 300)
      const prefix = from > 0 ? '…' : ''
      const suffix = to < clean.length ? '…' : ''
      const shifted: Array<[number, number]> = []
      for (const [a, b] of ranges) {
        if (b <= from || a >= to) continue
        shifted.push([Math.max(a, from) - from + prefix.length, Math.min(b, to) - from + prefix.length])
      }
      return { text: prefix + clean.slice(from, to) + suffix, ranges: shifted }
    }

    // Generador con semilla: cada corrida prueba las mismas líneas.
    let semilla = 12345
    const azar = (n: number): number => {
      semilla = (semilla * 1103515245 + 12345) % 2147483648
      return semilla % n
    }
    const PIEZAS = ['a', 'b', ' ', 'ñ', 'é', '€', '中', '😀', '\r', 'x']

    it('con caracteres de 1 a 4 bytes, coincidencias en cualquier lugar y líneas de hasta 4000 caracteres', () => {
      for (let caso = 0; caso < 400; caso++) {
        const largo = azar(4) === 0 ? azar(320) : azar(4000)
        const chars = Array.from({ length: largo }, () => PIEZAS[azar(PIEZAS.length)]!)
        // Desplazamientos en bytes al inicio de cada carácter, como los da rg.
        const inicios: number[] = []
        let pos = 0
        for (const c of chars) {
          inicios.push(pos)
          pos += Buffer.byteLength(c)
        }
        inicios.push(pos)
        const final = ['', '\n', '\r\n'][azar(3)]!
        const buf = Buffer.from(chars.join('') + final, 'utf8')
        const subs: Array<{ start: number; end: number }> = []
        let i = azar(Math.max(1, chars.length))
        while (i < chars.length && subs.length < 30) {
          const fin = Math.min(chars.length, i + azar(6))
          subs.push({ start: inicios[i]!, end: inicios[fin]! })
          i = fin + 1 + azar(400)
        }
        const linea = JSON.stringify({
          type: 'match',
          data: { path: { text: './a.txt' }, lines: { text: buf.toString('utf8') }, line_number: 1, submatches: subs }
        })
        const m = parseRgJson([linea], 2000).files[0]!.matches[0]!
        expect({ text: m.text, ranges: m.ranges }, `caso ${caso}`).toEqual(referencia(buf, subs))
      }
    })
  })

  describe('el recorte no parte un par sustituto', () => {
    // Una unidad suelta de un par (alta sin baja o baja sin alta).
    const SUELTA = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/
    const emoji = '😀'
    const bytes = (t: string): number => Buffer.byteLength(t)

    it('con un emoji justo en el borde final de la ventana', () => {
      // La ventana va de 0 a 300 unidades; el emoji ocupa las unidades 299 y 300.
      const texto = 'foo' + 'a'.repeat(296) + emoji + 'b'.repeat(100) + '\n'
      const r = parseRgJson([match('./a.txt', 1, texto, [['foo', 0, 3]])], 2000)
      const m = r.files[0]!.matches[0]!
      expect(m.text.endsWith('…')).toBe(true)
      expect(m.text).not.toMatch(SUELTA)
    })

    it('con un emoji justo en el borde inicial de la ventana', () => {
      // La primera coincidencia está en la unidad 400: la ventana empieza en la 320,
      // que es la mitad baja del emoji de las unidades 319 y 320.
      const antes = 'a'.repeat(319) + emoji + 'b'.repeat(79)
      const texto = antes + 'foo' + 'c'.repeat(500) + '\n'
      const ini = bytes(antes)
      const r = parseRgJson([match('./a.txt', 1, texto, [['foo', ini, ini + 3]])], 2000)
      const m = r.files[0]!.matches[0]!
      expect(m.text.startsWith('…')).toBe(true)
      expect(m.text).not.toMatch(SUELTA)
      // El rango sigue sobre la coincidencia.
      expect(m.text.slice(m.ranges[0]![0], m.ranges[0]![1])).toBe('foo')
    })
  })

  describe('rangeColumns: las columnas de cada coincidencia, para que un clic elija la suya', () => {
    it('una por rango, sobre la línea completa y en unidades de JS tras los acentos', () => {
      const texto = 'ñandú foo y foo\n'
      const a = Buffer.byteLength('ñandú ')
      const b = Buffer.byteLength('ñandú foo y ')
      const r = parseRgJson([match('./a.txt', 1, texto, [['foo', a, a + 3], ['foo', b, b + 3]])], 2000)
      const m = r.files[0]!.matches[0]!
      expect(m.ranges).toEqual([[6, 9], [12, 15]])
      expect(m.rangeColumns).toEqual([[6, 9], [12, 15]])
      expect(m.columns).toEqual([6, 9])
    })

    it('con la línea recortada, sigue alineada con los rangos que se ven pero con las columnas de la línea completa', () => {
      const texto = 'a'.repeat(1000) + 'AGUJA' + 'b'.repeat(50) + 'AGUJA' + 'c'.repeat(1000) + '\n'
      const r = parseRgJson([match('./a.txt', 1, texto, [['AGUJA', 1000, 1005], ['AGUJA', 1055, 1060]])], 2000)
      const m = r.files[0]!.matches[0]!
      expect(m.ranges).toHaveLength(2)
      expect(m.rangeColumns).toEqual([[1000, 1005], [1055, 1060]])
      for (const [x, y] of m.ranges) expect(m.text.slice(x, y)).toBe('AGUJA')
    })

    it('si el recorte deja fuera una coincidencia, su columna tampoco está', () => {
      const texto = 'AGUJA' + 'b'.repeat(2000) + 'AGUJA' + '\n'
      const r = parseRgJson([match('./a.txt', 1, texto, [['AGUJA', 0, 5], ['AGUJA', 2005, 2010]])], 2000)
      const m = r.files[0]!.matches[0]!
      expect(m.ranges).toHaveLength(1)
      expect(m.rangeColumns).toEqual([[0, 5]])
    })
  })
})
