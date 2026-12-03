import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { TermiaApi, Unsubscribe } from '../shared/api'

// La única puerta entre la interfaz y el proceso principal: funciones
// concretas, nunca ipcRenderer completo.

function subscribe<T>(channel: string, cb: (payload: T) => void): Unsubscribe {
  const listener = (_event: IpcRendererEvent, payload: T) => cb(payload)
  ipcRenderer.on(channel, listener)
  return () => {
    ipcRenderer.removeListener(channel, listener)
  }
}

const renderer = process.argv.includes('--termia-renderer=dom') ? 'dom' : 'webgl'
const homeArg = '--termia-home='
const home = process.argv.find((a) => a.startsWith(homeArg))?.slice(homeArg.length) ?? ''

const api: TermiaApi = {
  pty: {
    spawn: (r) => ipcRenderer.invoke('pty:spawn', r),
    write: (id, data) => ipcRenderer.send('pty:write', id, data),
    writeBinary: (id, bytes) => ipcRenderer.send('pty:writeBinary', id, bytes),
    resize: (id, cols, rows) => ipcRenderer.send('pty:resize', id, cols, rows),
    kill: (id) => ipcRenderer.send('pty:kill', id),
    ack: (id, chars) => ipcRenderer.send('pty:ack', id, chars),
    foregroundProcess: (id) => ipcRenderer.invoke('pty:foreground', id),
    openFolder: (id) => ipcRenderer.send('pty:openFolder', id),
    onData: (cb) => subscribe('pty:data', cb),
    onExit: (cb) => subscribe('pty:exit', cb)
  },
  git: {
    status: (cwd, opts) => ipcRenderer.invoke('git:status', cwd, opts)
  },
  files: {
    list: (root, rel) => ipcRenderer.invoke('files:list', root, rel),
    read: (root, rel) => ipcRenderer.invoke('files:read', root, rel),
    write: (root, rel, text, expectedHash) => ipcRenderer.invoke('files:write', root, rel, text, expectedHash),
    watch: (set) => ipcRenderer.send('files:watch', set),
    reveal: (root, rel) => ipcRenderer.send('files:reveal', root, rel),
    onChange: (cb) => subscribe('files:changed', cb)
  },
  search: {
    start: (id, req) => ipcRenderer.invoke('search:start', id, req),
    cancel: (id) => ipcRenderer.send('search:cancel', id)
  },
  explain: {
    start: (r) => ipcRenderer.invoke('explain:start', r),
    cancel: (id) => ipcRenderer.send('explain:cancel', id),
    onEvent: (cb) => subscribe('explain:event', cb)
  },
  sessions: {
    list: (root) => ipcRenderer.invoke('sessions:list', root)
  },
  gitlab: {
    overview: (opts) => ipcRenderer.invoke('gitlab:overview', opts),
    connect: () => ipcRenderer.invoke('gitlab:connect'),
    cancelConnect: () => ipcRenderer.send('gitlab:cancelConnect'),
    disconnect: () => ipcRenderer.invoke('gitlab:disconnect'),
    pipeline: (projectId, pipelineId) => ipcRenderer.invoke('gitlab:pipeline', projectId, pipelineId),
    findings: (projectId, pipelineId) => ipcRenderer.invoke('gitlab:findings', projectId, pipelineId),
    jobLog: (projectId, jobId) => ipcRenderer.invoke('gitlab:jobLog', projectId, jobId),
    explainJob: (projectId, jobId) => ipcRenderer.invoke('gitlab:explainJob', projectId, jobId),
    follow: (consoleId) => ipcRenderer.invoke('gitlab:follow', consoleId),
    hide: (folder, projectPath) => ipcRenderer.invoke('gitlab:hide', folder, projectPath),
    onRevealPipeline: (cb) => subscribe('gitlab:revealPipeline', cb)
  },
  ports: {
    list: () => ipcRenderer.invoke('ports:list'),
    kill: (pid, port) => ipcRenderer.invoke('ports:kill', pid, port),
    stopContainer: (name) => ipcRenderer.invoke('ports:stopContainer', name),
    routerLast: () => ipcRenderer.invoke('ports:routerLast'),
    routerConfigured: () => ipcRenderer.invoke('ports:routerConfigured'),
    routerList: () => ipcRenderer.invoke('ports:routerList'),
    routerOpen: (port) => ipcRenderer.invoke('ports:routerOpen', port),
    routerClose: (port) => ipcRenderer.invoke('ports:routerClose', port)
  },
  system: {
    snapshot: (opts) => ipcRenderer.invoke('system:snapshot', opts),
    setAwake: (on) => ipcRenderer.invoke('system:setAwake', on),
    terminate: (pid) => ipcRenderer.invoke('system:terminate', pid),
    service: (index, action) => ipcRenderer.invoke('system:service', index, action),
    onChange: (cb) => subscribe('system:changed', cb)
  },
  projects: {
    resolve: (cwd) => ipcRenderer.invoke('projects:resolve', cwd)
  },
  routes: {
    list: () => ipcRenderer.invoke('routes:list'),
    addFavorite: (path) => ipcRenderer.invoke('routes:addFavorite', path),
    updateFavorite: (path, patch) => ipcRenderer.invoke('routes:updateFavorite', path, patch),
    removeFavorite: (path) => ipcRenderer.invoke('routes:removeFavorite', path),
    setColor: (path, color) => ipcRenderer.invoke('routes:setColor', path, color),
    touchRecent: (path) => ipcRenderer.invoke('routes:touchRecent', path),
    exists: (paths) => ipcRenderer.invoke('routes:exists', paths),
    onChange: (cb) => subscribe('routes:changed', cb)
  },
  settings: {
    get: () => ipcRenderer.invoke('settings:get'),
    update: (p) => ipcRenderer.invoke('settings:update', p),
    onChange: (cb) => subscribe('settings:changed', cb)
  },
  layout: {
    get: () => ipcRenderer.invoke('layout:get'),
    report: (r) => ipcRenderer.send('layout:report', r)
  },
  music: {
    get: () => ipcRenderer.invoke('music:get'),
    command: (r) => ipcRenderer.invoke('music:command', r),
    seek: (r) => ipcRenderer.invoke('music:seek', r),
    openPermissions: () => ipcRenderer.send('music:openPermissions'),
    onChange: (cb) => subscribe('music:changed', cb)
  },
  limits: {
    get: () => ipcRenderer.invoke('limits:get'),
    onChange: (cb) => subscribe('limits:changed', cb)
  },
  app: {
    closeWindow: () => ipcRenderer.send('app:closeWindow'),
    setBusyCount: (n) => ipcRenderer.send('app:setBusyCount', n),
    setDirtyCount: (n) => ipcRenderer.send('app:setDirtyCount', n),
    notifyClaude: (n) => ipcRenderer.send('app:notifyClaude', n),
    setAttentionCount: (n) => ipcRenderer.send('app:setAttentionCount', n),
    copyText: (text) => ipcRenderer.send('app:copyText', text)
  },
  config: { renderer, home },
  onMenu: (cb) => {
    const off = subscribe('menu:action', cb)
    // Ya se escucha: el proceso principal puede entregar lo que tenía guardado.
    ipcRenderer.send('menu:ready')
    return off
  },
  onActivateConsole: (cb) => subscribe('app:activateConsole', cb),
  openExternal: (url) => ipcRenderer.send('app:openExternal', url)
}

contextBridge.exposeInMainWorld('termia', api)
