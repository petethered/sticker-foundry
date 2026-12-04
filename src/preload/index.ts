import { contextBridge, ipcRenderer } from 'electron'
import { IPC, type IcolorApi } from '../shared/api'

/** Calls `cb` with each message on `channel`; returns a function that stops listening. */
function listen<T extends unknown[]>(channel: string, cb: (...args: T) => void): () => void {
  const listener = (_e: Electron.IpcRendererEvent, ...args: unknown[]): void => cb(...(args as T))
  ipcRenderer.on(channel, listener)
  return () => void ipcRenderer.removeListener(channel, listener)
}

const api: IcolorApi = {
  queues: () => ipcRenderer.invoke(IPC.queues),
  queueState: (name) => ipcRenderer.invoke(IPC.queueState, name),
  send: (req) => ipcRenderer.invoke(IPC.send, req),
  openProject: () => ipcRenderer.invoke(IPC.openProject),
  saveProject: (bytes, path) => ipcRenderer.invoke(IPC.saveProject, bytes, path),
  pickImages: () => ipcRenderer.invoke(IPC.pickImages),
  recent: () => ipcRenderer.invoke(IPC.recent),
  openRecent: (path) => ipcRenderer.invoke(IPC.openRecent, path),
  materials: () => ipcRenderer.invoke(IPC.materials),
  saveMaterial: (m) => ipcRenderer.invoke(IPC.saveMaterial, m),
  readableImages: (files) => ipcRenderer.invoke(IPC.readableImages, files),
  fetchImage: (url) => ipcRenderer.invoke(IPC.fetchImage, url),
  onOpenFiles: (cb) => listen(IPC.openFiles, cb),
  setEdited: (edited) => ipcRenderer.send(IPC.setEdited, edited),
  onCloseRequest: (cb) => listen(IPC.closeRequest, cb),
  answerClose: (ok) => ipcRenderer.send(IPC.answerClose, ok),
  onOpenProject: (cb) => listen(IPC.openProjectFile, cb),
  onMenuCommand: (cb) => listen(IPC.menuCommand, cb),
  onUpdateReady: (cb) => listen(IPC.updateReady, cb),
  installUpdate: () => ipcRenderer.invoke(IPC.installUpdate)
}

contextBridge.exposeInMainWorld('icolor', api)
