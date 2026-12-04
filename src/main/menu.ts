import { basename } from 'node:path'
import type { MenuItemConstructorOptions } from 'electron'
import type { MenuCommand } from '../shared/api'

/** What the menu needs from the main process; kept apart so the template can be tested. */
export interface MenuActions {
  /** Hands a command to the window's renderer. */
  send(command: MenuCommand): void
  /** Pops the File menu up over the window (⌘F). */
  showFileMenu(): void
  /** Empties Open Recent (its Clear Menu item). */
  clearRecent(): void
  /** Check for Updates… in the app menu. */
  checkForUpdates(): void
}

type PlainCommand = Exclude<MenuCommand['type'], 'openRecent'>
const sender = (actions: MenuActions) => (type: PlainCommand) => (): void => actions.send({ type })

/** The File menu's items, shared by the menu bar and the ⌘F pop-up. */
export function fileMenuItems(
  recent: string[],
  actions: MenuActions
): MenuItemConstructorOptions[] {
  const send = sender(actions)
  return [
    { label: 'New', accelerator: 'CmdOrCtrl+N', click: send('new') },
    { label: 'Open…', accelerator: 'CmdOrCtrl+O', click: send('open') },
    {
      label: 'Open Recent',
      submenu: [
        ...recent.map((path): MenuItemConstructorOptions => ({
          label: basename(path),
          sublabel: path,
          click: () => actions.send({ type: 'openRecent', path })
        })),
        ...(recent.length
          ? [{ type: 'separator' } as const]
          : [{ label: 'No Recent Projects', enabled: false }]),
        { label: 'Clear Menu', enabled: recent.length > 0, click: () => actions.clearRecent() }
      ]
    },
    { type: 'separator' },
    { label: 'Add Images…', accelerator: 'CmdOrCtrl+I', click: send('addImages') },
    {
      label: 'Add Contact Sheet…',
      accelerator: 'Shift+CmdOrCtrl+I',
      click: send('addContactSheet')
    },
    { type: 'separator' },
    { label: 'Save', accelerator: 'CmdOrCtrl+S', click: send('save') },
    { label: 'Save As…', accelerator: 'Shift+CmdOrCtrl+S', click: send('saveAs') },
    { type: 'separator' },
    // Focus only; see runMenuCommand.
    { label: 'Print…', accelerator: 'CmdOrCtrl+P', click: send('print') },
    { type: 'separator' },
    { role: 'close' }
  ]
}

/** The application menu: File, Edit, Stickers, View and Window (and the app menu on a Mac). */
export function menuTemplate(
  recent: string[],
  actions: MenuActions,
  isMac = process.platform === 'darwin'
): MenuItemConstructorOptions[] {
  const send = sender(actions)
  return [
    ...(isMac
      ? [
          {
            role: 'appMenu' as const,
            submenu: [
              { role: 'about' as const },
              { label: 'Check for Updates…', click: () => actions.checkForUpdates() },
              { type: 'separator' as const },
              { role: 'services' as const },
              { type: 'separator' as const },
              { role: 'hide' as const },
              { role: 'hideOthers' as const },
              { role: 'unhide' as const },
              { type: 'separator' as const },
              { role: 'quit' as const }
            ]
          }
        ]
      : []),
    {
      label: 'File',
      submenu: [
        ...fileMenuItems(recent, actions),
        // Hidden; macOS still answers its shortcut.
        {
          label: 'Show File Menu',
          accelerator: 'CmdOrCtrl+F',
          visible: false,
          acceleratorWorksWhenHidden: true,
          click: () => actions.showFileMenu()
        }
      ]
    },
    {
      label: 'Edit',
      submenu: [
        // The renderer undoes typing while a text field has focus, else the last project change.
        { label: 'Undo', accelerator: 'CmdOrCtrl+Z', click: send('undo') },
        { label: 'Redo', accelerator: 'Shift+CmdOrCtrl+Z', click: send('redo') },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' }
      ]
    },
    {
      label: 'Stickers',
      submenu: [
        { label: 'Duplicate', accelerator: 'CmdOrCtrl+D', click: send('duplicate') },
        // No accelerator: macOS would take Backspace from text fields. The renderer handles the key.
        { label: 'Remove…', click: send('remove') },
        { type: 'separator' },
        { label: 'Free Layout', accelerator: 'CmdOrCtrl+1', click: send('layoutFree') },
        { label: 'Sticker Sheets', accelerator: 'CmdOrCtrl+2', click: send('layoutSheet') }
      ]
    },
    {
      label: 'View',
      submenu: [
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' }
      ]
    },
    { role: 'windowMenu' }
  ]
}
