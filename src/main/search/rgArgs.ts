import type { SearchRequest } from '../../shared/search'

// Argumentos de ripgrep. Se lanza sin shell y con `cwd` en la raíz, así las
// rutas salen relativas. El texto va después de `-e` y de `--`: aunque empiece
// con un guion, nunca se lee como opción.
// --max-columns no afecta a --json (rg entrega la línea completa); se deja por
// si se usa sin JSON. El recorte de líneas largas lo hace parseRgJson.
export function rgArgs(r: SearchRequest): string[] {
  const args = ['--json', '--hidden', '-g', '!.git', '--max-filesize', '2M', '--max-columns', '2000']
  args.push(r.caseSensitive ? '-s' : '-i')
  if (!r.regex) args.push('-F')
  args.push('-e', r.query, '--', '.')
  return args
}
