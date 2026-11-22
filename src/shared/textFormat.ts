export interface TextFormat {
  eol: 'lf' | 'crlf'
  finalNewline: boolean
  bom: boolean
}

// Separa el formato del archivo (BOM, tipo de salto de línea, salto final) del
// texto, que queda con LF y sin BOM para el editor. `joinFormat` lo devuelve
// tal cual estaba.
export function splitFormat(raw: string): { text: string } & TextFormat {
  const bom = raw.startsWith('﻿')
  const sinBom = bom ? raw.slice(1) : raw
  const eol: TextFormat['eol'] = sinBom.includes('\r\n') ? 'crlf' : 'lf'
  const lf = eol === 'crlf' ? sinBom.replace(/\r\n/g, '\n') : sinBom
  const finalNewline = lf.endsWith('\n')
  return { text: finalNewline ? lf.slice(0, -1) : lf, eol, finalNewline, bom }
}

export function joinFormat(text: string, f: TextFormat): string {
  const conSalto = f.finalNewline ? text + '\n' : text
  const cuerpo = f.eol === 'crlf' ? conSalto.replace(/\n/g, '\r\n') : conSalto
  return f.bom ? '﻿' + cuerpo : cuerpo
}
