import { contextBridge, ipcRenderer } from 'electron'
import { IPC, type DroppedFile, type IcolorApi } from '../shared/api'

const api: IcolorApi = {
  queues: () => ipcRenderer.invoke(IPC.queues),
  queueState: (name) => ipcRenderer.invoke(IPC.queueState, name),
  send: (req) => ipcRenderer.invoke(IPC.send, req),
  openProject: () => ipcRenderer.invoke(IPC.openProject),
  saveProject: (bytes, path) => ipcRenderer.invoke(IPC.saveProject, bytes, path),
  recent: () => ipcRenderer.invoke(IPC.recent),
  openRecent: (path) => ipcRenderer.invoke(IPC.openRecent, path),
  materials: () => ipcRenderer.invoke(IPC.materials),
  saveMaterial: (m) => ipcRenderer.invoke(IPC.saveMaterial, m),
  readableImages: (files) => ipcRenderer.invoke(IPC.readableImages, files),
  fetchImage: (url) => ipcRenderer.invoke(IPC.fetchImage, url),
  onOpenFiles: (cb) => {
    ipcRenderer.on(IPC.openFiles, (_e, files: DroppedFile[]) => cb(files))
  },
  setEdited: (edited) => ipcRenderer.send(IPC.setEdited, edited),
  onCloseRequest: (cb) => {
    ipcRenderer.on(IPC.closeRequest, () => cb())
  },
  answerClose: (ok) => ipcRenderer.send(IPC.answerClose, ok),
  onOpenProject: (cb) => {
    ipcRenderer.on(IPC.openProjectFile, (_e, project: { bytes: Uint8Array; path: string }) =>
      cb(project)
    )
  }
}

contextBridge.exposeInMainWorld('icolor', api)
