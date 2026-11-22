import { describe, expect, it, vi } from 'vitest'
import type { RunResult } from '../../src/main/exec/run'
import { PortsService } from '../../src/main/ports/PortsService'
import { InvalidInputError } from '../../src/main/validate'
import type { ConfigResult } from '../../src/main/config/localConfig'

const ok = (stdout = ''): RunResult => ({ code: 0, stdout, stderr: '', timedOut: false, canceled: false, error: null })
const LSOF_OUT = 'p300\ncnode\nn*:3000\np900\ncpython\nn127.0.0.1:8000\n'
const PS_OUT = '  300   200 ttys001 node\n  200   100 ttys001 zsh\n  100     1 ?? login\n  900     1 ?? python\n'
const RULES = [
  'ON TCP 8080 -> 192.0.2.5:8080 dev-8080',
  'ON TCP 443 -> 192.0.2.9:443 web [protegida]',
  'ON TCP 8000:8010 -> 192.0.2.5:8000 rango'
].join('\n')

function config(forward = true): ConfigResult {
  return {
    error: null,
    config: {
      services: [],
      gitlab: { secret: 'gitlab', appId: null },
      portForward: forward
        ? { list: ['rtr', 'listar'], open: ['rtr', 'abrir', '{puerto}'], close: ['rtr', 'cerrar', '{puerto}'] }
        : null
    }
  }
}

function make(
  opts: {
    forward?: boolean
    resolveError?: string
    rules?: string
    lsof?: Partial<RunResult>
    ps?: string
    psFails?: boolean
    docker?: Partial<RunResult>
    localAddresses?: string[] | (() => string[])
    gate?: (args: string[]) => Promise<void> | undefined
    actionFails?: string // «abrir» y «cerrar» salen con error y este mensaje
    listStderr?: string // el comando «listar» sale con error y este mensaje
  } = {}
) {
  let lsofNow: string | null = null
  const run = vi.fn(async (file: string, args: string[], _o?: unknown): Promise<RunResult> => {
    if (file === '/usr/sbin/lsof') return { ...ok(LSOF_OUT), ...opts.lsof, ...(lsofNow === null ? {} : { stdout: lsofNow }) }
    if (file === '/bin/ps') return opts.psFails ? { ...ok(''), code: null, timedOut: true } : ok(opts.ps ?? PS_OUT)
    if (file === '/bin/kill') return ok()
    if (file === '/x/docker') return { ...ok(''), ...opts.docker }
    await opts.gate?.(args)
    if (args[0] === 'listar' && opts.listStderr) return { ...ok(''), code: 1, stderr: opts.listStderr }
    if (args[0] === 'listar') return ok(opts.rules ?? RULES)
    if (opts.actionFails) return { ...ok('salida parcial'), code: 1, stderr: opts.actionFails }
    return ok('hecho')
  })
  const tools = {
    env: async () => ({ PATH: '/bin' }),
    which: async () => '/x/rtr',
    resolve: async (spec: string[]) =>
      opts.resolveError ? { error: opts.resolveError } : { file: '/x/' + spec[0], args: spec.slice(1) }
  }
  const service = new PortsService({
    run: run as never,
    tools,
    loadConfig: async () => config(opts.forward ?? true),
    shellPids: () => new Map([['c1', 100]]),
    dockerBin: '/x/docker',
    localAddresses: () => (typeof opts.localAddresses === 'function' ? opts.localAddresses() : (opts.localAddresses ?? [])),
    now: () => 1234
  })
  return { service, run, setLsof: (out: string) => (lsofNow = out) }
}

describe('PortsService', () => {
  it('list corre lsof con los argumentos exactos y asigna la consola', async () => {
    const { service, run } = make()
    const ports = await service.list()
    const call = run.mock.calls.find((c) => c[0] === '/usr/sbin/lsof')!
    expect(call[1]).toEqual(['-nP', '-iTCP', '-sTCP:LISTEN', '-F', 'pcn'])
    expect(call[2]).toMatchObject({ timeoutMs: 5000 })
    expect(ports.map((p) => [p.port, p.exposure, p.consoleId])).toEqual([[3000, 'all', 'c1'], [8000, 'local', null]])
  })

  it('kill rechaza un pid que no salió en el último list y termina el que sí', async () => {
    const { service, run } = make()
    await expect(service.kill(300, 3000)).rejects.toBeInstanceOf(InvalidInputError)
    await service.list()
    await service.kill(300, 3000)
    expect(run).toHaveBeenLastCalledWith('/bin/kill', ['-TERM', '300'], expect.anything())
    await expect(service.kill(301, 3000)).rejects.toBeInstanceOf(InvalidInputError)
  })

  it('kill exige que el pid siga siendo el proceso del puerto que mostró la lista', async () => {
    const { service, run, setLsof } = make()
    await service.list()
    // El pid corresponde a otro puerto del listado: no es lo que vio el usuario.
    await expect(service.kill(300, 8000)).rejects.toBeInstanceOf(InvalidInputError)
    // El pid 300 ya es otro proceso (el sistema reutilizó el número) en el mismo puerto.
    setLsof('p300\ncpython\nn*:3000\n')
    await expect(service.kill(300, 3000)).rejects.toBeInstanceOf(InvalidInputError)
    // Y si el proceso ya no escucha, tampoco.
    setLsof('')
    await expect(service.kill(300, 3000)).rejects.toBeInstanceOf(InvalidInputError)
    expect(run.mock.calls.some((c) => c[0] === '/bin/kill')).toBe(false)
  })

  it('routerOpen llena {puerto}, usa 90 s y devuelve las reglas', async () => {
    const { service, run } = make()
    const r = await service.routerOpen(3000)
    const open = run.mock.calls.find((c) => c[1][0] === 'abrir')!
    expect(open[1]).toEqual(['abrir', '3000'])
    expect(open[2]).toMatchObject({ timeoutMs: 90000 })
    expect(r.ok).toBe(true)
    expect(r.rules).toHaveLength(3)
    await expect(service.routerOpen(0)).rejects.toBeInstanceOf(InvalidInputError)
  })

  it('routerClose solo cierra reglas no protegidas del último listado', async () => {
    const { service, run } = make()
    await expect(service.routerClose(8080)).rejects.toBeInstanceOf(InvalidInputError)
    await service.routerList()
    await expect(service.routerClose(443)).rejects.toBeInstanceOf(InvalidInputError)
    await expect(service.routerClose(8000)).rejects.toBeInstanceOf(InvalidInputError)
    await expect(service.routerClose(9999)).rejects.toBeInstanceOf(InvalidInputError)
    expect(run.mock.calls.some((c) => c[1][0] === 'cerrar')).toBe(false)
    const r = await service.routerClose(8080)
    expect(r.ok).toBe(true)
    expect(run.mock.calls.some((c) => c[1][0] === 'cerrar' && c[1][1] === '8080')).toBe(true)
  })

  it('routerConfigured explica el error de reenvío de config.json', async () => {
    const run = vi.fn()
    const service = new PortsService({
      run: run as never,
      tools: { env: async () => ({}), which: async () => null, resolve: async () => ({ error: 'x' }) },
      loadConfig: async () => ({ ...config(false), error: 'servicio 1: x; reenvío de puertos: «abrir» debe llevar {puerto}' }),
      shellPids: () => new Map(),
      localAddresses: () => [],
      now: () => 0
    })
    expect(await service.routerConfigured()).toEqual({ configured: false, error: 'reenvío de puertos: «abrir» debe llevar {puerto}' })
  })

  it('sin portForward no está configurado y las acciones lanzan', async () => {
    const { service } = make({ forward: false })
    expect(await service.routerConfigured()).toEqual({ configured: false, error: null })
    await expect(service.routerList()).rejects.toBeInstanceOf(InvalidInputError)
    await expect(service.routerOpen(80)).rejects.toBeInstanceOf(InvalidInputError)
    await expect(service.routerClose(80)).rejects.toBeInstanceOf(InvalidInputError)
  })

  it('un listar cuyo ejecutable no existe da ok: false con un mensaje claro', async () => {
    const { service, run } = make({ resolveError: 'No encontré «x» en el PATH' })
    const r = await service.routerList()
    expect(r).toMatchObject({ ok: false, rules: null, error: 'No encontré «x» en el PATH' })
    expect(run).not.toHaveBeenCalled()
  })

  it('no cierra un puerto si otra regla con el mismo puerto externo es protegida', async () => {
    const { service, run } = make({
      rules: 'ON TCP 8080 -> 192.0.2.5:8080 dev\nON UDP 8080 -> 192.0.2.5:8080 dns [protegida]'
    })
    await service.routerList()
    await expect(service.routerClose(8080)).rejects.toBeInstanceOf(InvalidInputError)
    expect(run.mock.calls.some((c) => c[1][0] === 'cerrar')).toBe(false)
  })

  it('no cierra un puerto cubierto por un rango protegido', async () => {
    const { service, run } = make({
      rules: 'ON TCP 8080 -> 192.0.2.5:8080 dev\nON TCP 8000:8100 -> 192.0.2.5:8000 rango [protegida]'
    })
    await service.routerList()
    await expect(service.routerClose(8080)).rejects.toBeInstanceOf(InvalidInputError)
    expect(run.mock.calls.some((c) => c[1][0] === 'cerrar')).toBe(false)
  })

  it('no abre un puerto cubierto por una regla protegida del último listado', async () => {
    const { service, run } = make({
      rules: 'ON TCP 8000:8100 -> 192.0.2.5:8000 rango [protegida]\nON TCP 443 -> 192.0.2.9:443 web [protegida]'
    })
    await service.routerList()
    await expect(service.routerOpen(8050)).rejects.toBeInstanceOf(InvalidInputError)
    await expect(service.routerOpen(443)).rejects.toBeInstanceOf(InvalidInputError)
    expect(run.mock.calls.some((c) => c[1][0] === 'abrir')).toBe(false)
    await service.routerOpen(9000)
    expect(run.mock.calls.some((c) => c[1][0] === 'abrir' && c[1][1] === '9000')).toBe(true)
  })

  it('las acciones del router van en fila', async () => {
    let release!: () => void
    const first = new Promise<void>((r) => (release = r))
    const started: string[] = []
    let n = 0
    const { service } = make({
      gate: (args) => {
        if (args[0] !== 'abrir') return undefined
        started.push(args[1]!)
        return n++ === 0 ? first : undefined
      }
    })
    const a = service.routerOpen(3000)
    const b = service.routerOpen(3001)
    await new Promise((r) => setTimeout(r, 20))
    expect(started).toEqual(['3000'])
    release()
    await Promise.all([a, b])
    expect(started).toEqual(['3000', '3001'])
  })

  it('si un listado falla, no se cierra nada con datos viejos', async () => {
    let fail = false
    const { service } = make({ gate: (args) => { if (args[0] === 'listar' && fail) throw new Error('x'); return undefined } })
    await service.routerList()
    fail = true
    await expect(service.routerList()).rejects.toThrow()
    await expect(service.routerClose(8080)).rejects.toBeInstanceOf(InvalidInputError)
  })

  it('list falla con mensaje si lsof se cancela o falla sin salida', async () => {
    await expect(make({ lsof: { canceled: true, code: null, stdout: '' } }).service.list()).rejects.toThrow(/cancel/)
    await expect(
      make({ lsof: { code: 2, stdout: '', stderr: 'lsof: boom\n' } }).service.list()
    ).rejects.toThrow(/boom/)
  })

  it('list decodifica nombres con \\x20', async () => {
    const { service } = make({ lsof: { stdout: 'p300\ncGoogle\\x20Chrome\nn*:3000\n' } })
    expect((await service.list())[0]!.process).toBe('Google Chrome')
  })

  it('list sin backend de Docker no llama a docker', async () => {
    const { service, run } = make()
    await service.list()
    expect(run.mock.calls.some((c) => c[0] === '/x/docker')).toBe(false)
  })

  describe('Docker', () => {
    const LSOF_DOCKER = 'p500\nccom.docker.backend\nn*:3307\n'
    const PS_DOCKER = '  500     1 ??       /Applications/Docker.app/Contents/MacOS/com.docker.backend\n'

    it('un puerto de Docker con contenedor se detiene y su backend nunca se termina', async () => {
      const { service, run } = make({
        lsof: { stdout: LSOF_DOCKER },
        ps: PS_DOCKER,
        docker: { stdout: 'db\tmysql:8.0\t0.0.0.0:3307->3306/tcp\n' }
      })
      const [port] = await service.list()
      expect(port).toMatchObject({ group: 'tuyo', label: 'db', action: 'detener', container: { name: 'db', image: 'mysql:8.0' } })
      const docker = run.mock.calls.find((c) => c[0] === '/x/docker')!
      expect(docker[1]).toEqual(['ps', '--format', '{{.Names}}\t{{.Image}}\t{{.Ports}}'])
      await expect(service.kill(500, 3307)).rejects.toBeInstanceOf(InvalidInputError)
      expect(run.mock.calls.some((c) => c[0] === '/bin/kill')).toBe(false)
      await service.stopContainer('db')
      expect(run).toHaveBeenLastCalledWith('/x/docker', ['stop', 'db'], expect.objectContaining({ timeoutMs: 30000 }))
      await expect(service.stopContainer('otro')).rejects.toBeInstanceOf(InvalidInputError)
    })

    it('si docker ps falla, el puerto queda en Apps como Docker y sin acción', async () => {
      const { service } = make({ lsof: { stdout: LSOF_DOCKER }, ps: PS_DOCKER, docker: { code: 1, stderr: 'no daemon' } })
      const [port] = await service.list()
      expect(port).toMatchObject({ group: 'app', label: 'Docker', action: null, container: null })
      await expect(service.kill(500, 3307)).rejects.toBeInstanceOf(InvalidInputError)
      await expect(service.stopContainer('db')).rejects.toBeInstanceOf(InvalidInputError)
    })
  })

  it('kill rechaza procesos de macOS y permite los lanzados desde una terminal', async () => {
    const { service, run } = make({
      lsof: { stdout: 'p700\ncrapportd\nn*:56130\np800\ncnode\nn*:4000\n' },
      ps: '  700     1 ??       /usr/libexec/rapportd\n  800     1 ttys002  /opt/homebrew/bin/node\n'
    })
    const ports = await service.list()
    expect(ports.map((p) => [p.port, p.group, p.action])).toEqual([[4000, 'tuyo', 'terminar'], [56130, 'sistema', null]])
    await expect(service.kill(700, 56130)).rejects.toBeInstanceOf(InvalidInputError)
    await service.kill(800, 4000)
    expect(run).toHaveBeenLastCalledWith('/bin/kill', ['-TERM', '800'], expect.anything())
  })

  it('si ps falla, ningún proceso se puede terminar', async () => {
    const { service, run } = make({
      lsof: { stdout: 'p700\ncrapportd\nn*:56130\np800\ncnode\nn*:4000\n' },
      psFails: true
    })
    const ports = await service.list()
    expect(ports.map((p) => p.action)).toEqual([null, null])
    await expect(service.kill(700, 56130)).rejects.toBeInstanceOf(InvalidInputError)
    expect(run.mock.calls.some((c) => c[0] === '/bin/kill')).toBe(false)
  })

  it('routerList marca las reglas hacia esta Mac, su puerto interno y la hora; routerLast la guarda', async () => {
    const { service } = make({
      localAddresses: ['192.0.2.5'],
      rules: [
        'ON TCP 8080 -> 192.0.2.5:8080 dev-8080',
        'ON TCP 443 -> 192.0.2.9:443 web [protegida]',
        'ON TCP 8000:8010 -> 192.0.2.5:8000:8010 rango',
        'OFF TCP 9 -> algo raro'
      ].join('\n')
    })
    expect(service.routerLast()).toBeNull()
    const r = await service.routerList()
    expect(r.readAt).toBe(1234)
    expect(r.rules!.map((x) => [x.name, x.toThisMac, x.internalPort])).toEqual([
      ['dev-8080', true, 8080],
      ['web', false, 443],
      ['rango', true, null],
      ['raro', false, null]
    ])
    expect(service.routerLast()).toEqual(r)
  })

  it('una lectura que se cae a la mitad no deja una lectura vieja que salte las protegidas', async () => {
    let broken = false
    const { service, run } = make({
      localAddresses: () => {
        if (broken) throw new Error('sin interfaces')
        return []
      }
    })
    await service.routerList()
    broken = true
    await expect(service.routerList()).rejects.toThrow()
    await expect(service.routerOpen(443)).rejects.toThrow()
    expect(run.mock.calls.some((c) => c[1][0] === 'abrir')).toBe(false)
  })

  it('routerLast también guarda una lectura fallida', async () => {
    const { service } = make({ resolveError: 'No encontré «x» en el PATH' })
    await service.routerList()
    expect(service.routerLast()).toMatchObject({ ok: false, error: 'No encontré «x» en el PATH' })
  })

  it('routerOpen sin una lectura previa lee las reglas primero y respeta las protegidas', async () => {
    const { service, run } = make()
    await expect(service.routerOpen(443)).rejects.toBeInstanceOf(InvalidInputError)
    expect(run.mock.calls.some((c) => c[1][0] === 'listar')).toBe(true)
    expect(run.mock.calls.some((c) => c[1][0] === 'abrir')).toBe(false)
  })

  it('si falla la lectura previa a Abrir, el error dice que el puerto no se abrió', async () => {
    const { service, run } = make({ listStderr: 'router sin respuesta' })
    const r = await service.routerOpen(3000)
    expect(r.ok).toBe(false)
    expect(r.error).toBe('No se abrió el puerto 3000: router sin respuesta')
    expect(run.mock.calls.some((c) => c[1][0] === 'abrir')).toBe(false)
  })

  it('dos lecturas del router a la vez comparten una sola ejecución de «listar»', async () => {
    let release!: () => void
    const hold = new Promise<void>((r) => (release = r))
    const { service, run } = make({ gate: (args) => (args[0] === 'listar' ? hold : undefined) })
    const first = service.routerList()
    const second = service.routerList() // p. ej. la vista se vuelve a abrir durante la lectura inicial
    await new Promise((r) => setTimeout(r, 20))
    release()
    const [a, b] = await Promise.all([first, second])
    expect(run.mock.calls.filter((c) => c[1][0] === 'listar')).toHaveLength(1)
    expect(b).toEqual(a)
    // Ya terminada, una lectura nueva sí vuelve a leer.
    await service.routerList()
    expect(run.mock.calls.filter((c) => c[1][0] === 'listar')).toHaveLength(2)
  })

  it('una lectura pedida después de una acción en fila no se une a una anterior a ella', async () => {
    let release!: () => void
    const hold = new Promise<void>((r) => (release = r))
    let firstList = true
    const { service, run } = make({
      gate: (args) => {
        if (args[0] !== 'listar' || !firstList) return undefined
        firstList = false
        return hold
      }
    })
    const read = service.routerList()
    const open = service.routerOpen(3000)
    const later = service.routerList()
    await new Promise((r) => setTimeout(r, 20))
    release()
    await Promise.all([read, open, later])
    // lectura inicial, lectura previa de la acción no (ya había lectura), la de después de abrir y la tardía.
    const orden = run.mock.calls.map((c) => c[1][0]).filter((x) => x === 'listar' || x === 'abrir')
    expect(orden).toEqual(['listar', 'abrir', 'listar', 'listar'])
  })

  it('routerLast conserva la salida de Abrir y se limpia con la siguiente lectura', async () => {
    const { service } = make()
    expect(service.routerLast()).toBeNull()
    await service.routerOpen(3000)
    expect(service.routerLast()).toMatchObject({ ok: true, actionOutput: 'hecho', error: null })
    await service.routerList()
    expect(service.routerLast()?.actionOutput).toBeNull()
  })

  it('routerLast conserva también el error de una acción que falló', async () => {
    const { service } = make({ actionFails: 'el router rechazó la regla' })
    const r = await service.routerOpen(3000)
    expect(r).toMatchObject({ ok: false, error: 'el router rechazó la regla', actionOutput: 'salida parcial' })
    expect(service.routerLast()).toEqual(r)
  })
})
