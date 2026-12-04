import { readFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { app, BrowserWindow, ipcMain, Menu, shell } from 'electron'
import { electronApp, is, optimizer } from '@electron-toolkit/utils'
import icon from '../../resources/icon.png?asset'
import { IPC, type DroppedFile, type MenuCommand } from '../shared/api'
import { MaterialLibrary } from './materials'
import { fileMenuItems, menuTemplate, type MenuActions } from './menu'
import { sortOpenedPaths } from './openFiles'
import { RecentProjects } from './recent'
import { Updater } from './updater'
import { isPrinting, registerIpc } from './ipc'

let mainWindow: BrowserWindow | null = null
let rendererReady = false
/** Files opened from Finder before the window could take them. */
const pendingFiles: string[] = []

let recent: RecentProjects | null = null

const updater = new Updater({
  window: () => mainWindow,
  ready: (version) => {
    if (mainWindow && rendererReady) mainWindow.webContents.send(IPC.updateReady, version)
  },
  printing: isPrinting
})

/** The renderer reports unsaved changes; while there are some, closing asks it first. */
let edited = false
/** Set once the user has answered (or there was nothing to lose), so the next close goes through. */
let closeAllowed = false
/** ⌘Q closes the window first; remembered so an approved close carries on quitting. */
let quitting = false
ipcMain.on(IPC.setEdited, (e, value: boolean) => {
  edited = value
  BrowserWindow.fromWebContents(e.sender)?.setDocumentEdited(value)
})
ipcMain.on(IPC.answerClose, (e, ok: boolean) => {
  if (!ok) {
    quitting = false
    return
  }
  closeAllowed = true
  if (quitting) app.quit()
  else BrowserWindow.fromWebContents(e.sender)?.close()
})
app.on('before-quit', () => (quitting = true))

async function deliverFiles(paths: string[]): Promise<void> {
  if (!mainWindow || !rendererReady) {
    pendingFiles.push(...paths)
    return
  }
  const { projects, images } = sortOpenedPaths(paths)
  const project = projects[projects.length - 1]
  if (project) {
    mainWindow.webContents.send(IPC.openProjectFile, {
      bytes: new Uint8Array(await readFile(project)),
      path: project
    })
    recent?.add(project)
  }
  if (images.length) {
    const files: DroppedFile[] = await Promise.all(
      images.map(async (p) => ({ name: basename(p), bytes: new Uint8Array(await readFile(p)) }))
    )
    mainWindow.webContents.send(IPC.openFiles, files)
  }
}

const menuActions: MenuActions = {
  send: (command: MenuCommand) => {
    if (mainWindow && rendererReady) mainWindow.webContents.send(IPC.menuCommand, command)
  },
  showFileMenu() {
    if (!mainWindow) return
    // Just inside the window's top-left corner, near the project bar's File buttons.
    Menu.buildFromTemplate(fileMenuItems(recent?.list() ?? [], menuActions)).popup({
      window: mainWindow,
      x: 12,
      y: 12
    })
  },
  clearRecent: () => recent?.clear(),
  checkForUpdates: () => updater.checkNow()
}

/** Builds the menu bar again, so Open Recent shows the current list. */
function refreshMenu(): void {
  Menu.setApplicationMenu(Menu.buildFromTemplate(menuTemplate(recent?.list() ?? [], menuActions)))
}

function createWindow(): void {
  rendererReady = false
  closeAllowed = false
  edited = false
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 600,
    show: false,
    title: 'Sticker Foundry',
    autoHideMenuBar: true,
    ...(process.platform === 'linux' ? { icon } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true
    }
  })
  mainWindow.on('ready-to-show', () => mainWindow?.show())
  mainWindow.on('close', (e) => {
    if (!edited || closeAllowed || !rendererReady) return
    e.preventDefault()
    mainWindow?.webContents.send(IPC.closeRequest)
  })
  mainWindow.on('closed', () => (mainWindow = null))
  mainWindow.webContents.on('did-finish-load', () => {
    rendererReady = true
    if (pendingFiles.length) void deliverFiles(pendingFiles.splice(0))
  })
  mainWindow.webContents.setWindowOpenHandler((details) => {
    void shell.openExternal(details.url)
    return { action: 'deny' }
  })
  if (is.dev && process.env['ELECTRON_RENDERER_URL'])
    void mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  else void mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
}

// Finder: files dropped on the dock icon or opened with the app. Can fire before ready.
app.on('open-file', (event, path) => {
  event.preventDefault()
  void deliverFiles([path])
})

app.whenReady().then(() => {
  electronApp.setAppUserModelId('com.meezer.stickerfoundry')
  // Packaged builds take the icon from the bundle; in development Electron would show its own.
  if (process.platform === 'darwin' && !app.isPackaged) app.dock?.setIcon(icon)
  app.on('browser-window-created', (_, window) => optimizer.watchWindowShortcuts(window))
  recent = new RecentProjects(app.getPath('userData'))
  recent.onChange(refreshMenu)
  refreshMenu()
  registerIpc(recent, new MaterialLibrary(app.getPath('userData')), updater)
  createWindow()
  updater.start()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
