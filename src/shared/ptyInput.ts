// Lo que la interfaz manda a la consola.

// El IPC acepta hasta 1 MB por mensaje. Un pegado más grande se manda en trozos,
// sin partir nunca un par sustituto (un emoji, por ejemplo): cada trozo se
// codifica en UTF-8 por separado y una mitad suelta se volvería "�".
export function splitForPty(data: string, max = 256_000): string[] {
  if (data.length <= max) return [data]
  const chunks: string[] = []
  let start = 0
  while (start < data.length) {
    let end = Math.min(start + max, data.length)
    const last = data.charCodeAt(end - 1)
    if (end < data.length && last >= 0xd800 && last <= 0xdbff) end -= 1
    chunks.push(data.slice(start, end))
    start = end
  }
  return chunks
}

// xterm.js entrega la entrada binaria (por ejemplo, el mouse en modo X10) como
// un texto donde cada carácter es un byte. Se convierte a bytes para que no
// pase por UTF-8, que cambiaría los mayores que 127.
export function binaryStringToBytes(s: string): Uint8Array {
  const bytes = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i) & 0xff
  return bytes
}
