const isHigh = (c: number): boolean => c >= 0xd800 && c <= 0xdbff
const isLow = (c: number): boolean => c >= 0xdc00 && c <= 0xdfff

// Ajusta los cortes [from, to) de un texto para no partir un par sustituto
// (un emoji, por ejemplo, son dos unidades de JS): si el corte cae en medio de
// uno, ese carácter queda fuera del tramo en vez de quedar a medias.
export function pairSafeCut(text: string, from: number, to: number): [number, number] {
  let a = from
  let b = to
  if (a > 0 && a < text.length && isLow(text.charCodeAt(a)) && isHigh(text.charCodeAt(a - 1))) a++
  if (b > a && b < text.length && isHigh(text.charCodeAt(b - 1)) && isLow(text.charCodeAt(b))) b--
  return [a, b]
}
