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

const api: TermiaApi = {
  pty: {
    spawn: (r) => ipcRenderer.invoke('pty:spawn', r),
    write: (id, data) => ipcRenderer.send('pty:write', id, data),
    resize: (id, cols, rows) => ipcRenderer.send('pty:resize', id, cols, rows),
    kill: (id) => ipcRenderer.send('pty:kill', id),
    ack: (id, chars) => ipcRenderer.send('pty:ack', id, chars),
    foregroundProcess: (id) => ipcRenderer.invoke('pty:foreground', id),
    onData: (cb) => subscribe('pty:data', cb),
    onExit: (cb) => subscribe('pty:exit', cb)
  }
}

contextBridge.exposeInMainWorld('termia', api)
