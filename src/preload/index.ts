import { contextBridge } from 'electron'

// La única puerta entre la interfaz y el proceso principal.
// Se llena en las tareas siguientes con una API mínima y tipada.
const api = {}

contextBridge.exposeInMainWorld('termia', api)
