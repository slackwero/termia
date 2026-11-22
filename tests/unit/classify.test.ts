import { describe, expect, it } from 'vitest'
import {
  appName,
  classifyPort,
  isDockerBackend,
  parseDockerPs,
  parsePsProcs,
  type ProcInfo
} from '../../src/main/ports/classify'

describe('parsePsProcs', () => {
  it('lee pid, ppid, tty y un ejecutable con espacios', () => {
    const out = [
      ' 62113  6423 ??       /Applications/Google Drive.app/Contents/MacOS/Google Drive',
      ' 7391  6372 ttys006  claude',
      'basura'
    ].join('\n')
    const procs = parsePsProcs(out)
    expect(procs.get(62113)).toEqual({
      ppid: 6423,
      tty: '??',
      comm: '/Applications/Google Drive.app/Contents/MacOS/Google Drive'
    })
    expect(procs.get(7391)).toEqual({ ppid: 6372, tty: 'ttys006', comm: 'claude' })
    expect(procs.size).toBe(2)
  })
})

describe('parseDockerPs', () => {
  it('mapea los puertos TCP publicados en el host a su contenedor', () => {
    const out = [
      'db\tmysql:8.0\t0.0.0.0:3307->3306/tcp, [::]:3307->3306/tcp',
      'web\tnginx\t127.0.0.1:8090->80/tcp',
      'x\ty\t3306/tcp',
      'u\tz\t0.0.0.0:53->53/udp'
    ].join('\n')
    const map = parseDockerPs(out)
    expect(map.get(3307)).toEqual({ name: 'db', image: 'mysql:8.0' })
    expect(map.get(8090)).toEqual({ name: 'web', image: 'nginx' })
    expect(map.has(3306)).toBe(false)
    expect(map.has(53)).toBe(false)
    expect(map.size).toBe(2)
  })

  it('expande los rangos publicados', () => {
    const map = parseDockerPs('r\tz\t0.0.0.0:8000-8002->8000-8002/tcp')
    expect([...map.keys()]).toEqual([8000, 8001, 8002])
  })
})

describe('parseDockerPs con nombres raros', () => {
  it('con --link usa el nombre propio del contenedor, no los alias con «/» ni la coma', () => {
    const out = ['db,web/db\tmysql:8.0\t0.0.0.0:3307->3306/tcp', 'web/cache,cache\tredis\t0.0.0.0:6380->6379/tcp'].join('\n')
    const map = parseDockerPs(out)
    expect(map.get(3307)).toEqual({ name: 'db', image: 'mysql:8.0' })
    expect(map.get(6380)).toEqual({ name: 'cache', image: 'redis' })
  })

  it('un nombre que no es de Docker (secuencias de escape, espacios, demasiado largo) no se acepta', () => {
    const out = [
      '\u001b[31mdb\tmysql\t0.0.0.0:3307->3306/tcp',
      'a b\tmysql\t0.0.0.0:3308->3306/tcp',
      `${'x'.repeat(129)}\tmysql\t0.0.0.0:3309->3306/tcp`,
      'solo/alias\tmysql\t0.0.0.0:3310->3306/tcp'
    ].join('\n')
    expect(parseDockerPs(out).size).toBe(0)
  })
})

describe('isDockerBackend y appName', () => {
  it('reconoce el backend de Docker por nombre o ruta', () => {
    expect(isDockerBackend('com.docker.backend', '/Applications/Docker.app/Contents/MacOS/com.docker.backend')).toBe(true)
    expect(isDockerBackend('vpnkit', 'vpnkit')).toBe(true)
    expect(isDockerBackend('node', '/opt/homebrew/bin/node')).toBe(false)
  })

  it('saca el nombre de la app de la ruta del ejecutable', () => {
    expect(appName('/Applications/Warp.app/Contents/MacOS/stable')).toBe('Warp')
    expect(appName('/Applications/Google Drive.app/Contents/MacOS/Google Drive')).toBe('Google Drive')
    expect(appName('adb')).toBeNull()
  })
})

describe('classifyPort', () => {
  const proc = (comm: string, tty = '??'): ProcInfo => ({ ppid: 1, tty, comm })
  const base = { consoleId: null, proc: undefined, container: undefined, dockerBackend: false }

  it('lo que corre en una consola de TermIA es tuyo y se puede terminar', () => {
    expect(classifyPort({ ...base, process: 'node', consoleId: 'c1', proc: proc('/opt/homebrew/bin/node', 'ttys001') })).toEqual({
      group: 'tuyo',
      label: 'node',
      action: 'terminar',
      container: null
    })
  })

  it('un puerto de Docker con contenedor se detiene, no se termina', () => {
    const container = { name: 'db', image: 'mysql:8.0' }
    expect(
      classifyPort({ ...base, process: 'com.docker.backend', dockerBackend: true, container, proc: proc('/Applications/Docker.app/Contents/MacOS/com.docker.backend') })
    ).toEqual({ group: 'tuyo', label: 'db', action: 'detener', container })
  })

  it('el backend de Docker nunca se termina, ni siquiera con una consola de TermIA como ancestro', () => {
    const container = { name: 'db', image: 'mysql:8.0' }
    const input = { ...base, process: 'com.docker.backend', consoleId: 'c1', dockerBackend: true, proc: proc('com.docker.backend', 'ttys001') }
    expect(classifyPort({ ...input, container })).toEqual({ group: 'tuyo', label: 'db', action: 'detener', container })
    expect(classifyPort(input)).toEqual({ group: 'app', label: 'Docker', action: null, container: null })
  })

  it('un puerto de Docker sin contenedor conocido no tiene acción', () => {
    expect(classifyPort({ ...base, process: 'com.docker.backend', dockerBackend: true })).toEqual({
      group: 'app',
      label: 'Docker',
      action: null,
      container: null
    })
  })

  it('Claude Code va a Apps aunque tenga terminal', () => {
    expect(classifyPort({ ...base, process: '2.1.328', proc: proc('claude', 'ttys006') })).toMatchObject({
      group: 'app',
      label: 'Claude Code',
      action: 'terminar'
    })
    expect(
      classifyPort({ ...base, process: '2.1.328', proc: proc('/Users/x/.local/share/claude/versions/2.1.328') })
    ).toMatchObject({ group: 'app', label: 'Claude Code' })
  })

  it('lo lanzado desde cualquier terminal es tuyo', () => {
    expect(classifyPort({ ...base, process: 'node', proc: proc('/opt/homebrew/bin/node', 'ttys003') })).toMatchObject({
      group: 'tuyo',
      label: 'node',
      action: 'terminar'
    })
  })

  it('los procesos de macOS no tienen acción y llevan un nombre legible', () => {
    expect(
      classifyPort({ ...base, process: 'ControlCenter', proc: proc('/System/Library/CoreServices/ControlCenter.app/Contents/MacOS/ControlCenter') })
    ).toEqual({ group: 'sistema', label: 'Receptor AirPlay', action: null, container: null })
    expect(classifyPort({ ...base, process: 'rapportd', proc: proc('/usr/libexec/rapportd') })).toMatchObject({
      group: 'sistema',
      label: 'Continuidad'
    })
    expect(classifyPort({ ...base, process: 'sshd', proc: proc('/usr/sbin/sshd') })).toMatchObject({
      group: 'sistema',
      label: 'sshd',
      action: null
    })
  })

  it('el resto son apps, con el nombre de su .app si lo tienen', () => {
    expect(classifyPort({ ...base, process: 'stable', proc: proc('/Applications/Warp.app/Contents/MacOS/stable') })).toEqual({
      group: 'app',
      label: 'Warp',
      action: 'terminar',
      container: null
    })
    expect(classifyPort({ ...base, process: 'adb', proc: proc('adb') })).toMatchObject({ group: 'app', label: 'adb' })
  })

  it('sin datos de ps no se puede terminar: podría ser un proceso de macOS', () => {
    expect(classifyPort({ ...base, process: 'rapportd' })).toEqual({ group: 'app', label: 'rapportd', action: null, container: null })
  })
})
