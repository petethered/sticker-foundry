import { readFile, writeFile } from 'node:fs/promises'
import { BrowserWindow, dialog, ipcMain } from 'electron'
import type { BuiltSticker } from '../core/sticker'
import { IPC, type DroppedFile, type SendRequest } from '../shared/api'
import { findQueues, queueState, submitPdf, submitRaw } from './cups'
import { readableImages } from './heic'
import { sendLabels } from './jobs'
import { fetchImage } from './webImage'
import type { Material } from '../core/materials'
import type { MaterialLibrary } from './materials'
import type { RecentProjects } from './recent'

const PROJECT_FILTER = [{ name: 'Sticker Foundry project', extensions: ['icstudio'] }]

/** Thin IPC wrappers over the print queue, job sending, dialogs and recent projects. */
export function registerIpc(recent: RecentProjects, materials: MaterialLibrary): void {
  ipcMain.handle(IPC.materials, () => materials.list())
  ipcMain.handle(IPC.saveMaterial, (_e, m: Material) => materials.save(m))
  ipcMain.handle(IPC.readableImages, (_e, files: DroppedFile[]) => readableImages(files))
  ipcMain.handle(IPC.fetchImage, (_e, url: string) => fetchImage(url))
  ipcMain.handle(IPC.queues, () => findQueues())
  ipcMain.handle(IPC.queueState, (_e, name: string) => queueState(name))
  ipcMain.handle(IPC.send, (_e, req: SendRequest) => {
    const stickers = new Map<string, BuiltSticker>(req.stickers.map((s) => [s.id, s.built]))
    return sendLabels(
      req.queue,
      req.labels,
      stickers,
      req.material,
      req.project,
      {
        submitPdf: (q, pdf, title, opts) => submitPdf(q, pdf, title, opts),
        submitRaw: (q, bytes, title) => submitRaw(q, bytes, title),
        log: (msg) => console.log(`[send] ${msg}`)
      },
      req.background
    )
  })
  ipcMain.handle(IPC.openProject, async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    const r = await (win
      ? dialog.showOpenDialog(win, { filters: PROJECT_FILTER, properties: ['openFile'] })
      : dialog.showOpenDialog({ filters: PROJECT_FILTER, properties: ['openFile'] }))
    if (r.canceled || r.filePaths.length === 0) return null
    const path = r.filePaths[0]
    const bytes = new Uint8Array(await readFile(path))
    recent.add(path)
    return { bytes, path }
  })
  ipcMain.handle(IPC.saveProject, async (e, bytes: Uint8Array, path?: string) => {
    let target = path
    if (!target) {
      const win = BrowserWindow.fromWebContents(e.sender)
      const opts = { filters: PROJECT_FILTER, defaultPath: 'Stickers.icstudio' }
      const r = await (win ? dialog.showSaveDialog(win, opts) : dialog.showSaveDialog(opts))
      if (r.canceled || !r.filePath) return null
      target = r.filePath
    }
    await writeFile(target, bytes)
    recent.add(target)
    return target
  })
  ipcMain.handle(IPC.recent, () => recent.list())
  ipcMain.handle(IPC.openRecent, async (_e, path: string) => {
    const bytes = new Uint8Array(await readFile(path))
    recent.add(path)
    return bytes
  })
}
