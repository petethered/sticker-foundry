import type { LayoutResult } from '../core/layout/pack'
import type { Material } from '../core/materials'
import type { Project } from '../core/project/schema'
import type { Background } from '../core/render/labelPdf'
import type { BuiltSticker } from '../core/sticker'

/** A print queue for an iColor 250 / LX610. */
export interface QueueInfo {
  name: string
  uri: string
  enabled: boolean
}

export type QueueStatus = { state: 'idle' | 'printing' | 'disabled' | 'unknown'; message: string }

export interface SendRequest {
  queue: string
  labels: LayoutResult['labels']
  stickers: { id: string; built: BuiltSticker }[]
  material: Material
  project: Pick<Project, 'mode' | 'copies' | 'colorMode'>
  /** Printed across every label behind the stickers. */
  background?: Background
}

/** What a menu item (or its shortcut) asks the window to do. */
export type MenuCommand =
  | {
      type:
        | 'new'
        | 'open'
        | 'save'
        | 'saveAs'
        | 'addImages'
        | 'addContactSheet'
        | 'print'
        | 'undo'
        | 'redo'
        | 'duplicate'
        | 'remove'
        | 'layoutFree'
        | 'layoutSheet'
    }
  | { type: 'openRecent'; path: string }

export interface DroppedFile {
  name: string
  bytes: Uint8Array
}

/** What the preload exposes as window.icolor. */
export interface IcolorApi {
  queues(): Promise<QueueInfo[]>
  queueState(name: string): Promise<QueueStatus>
  send(req: SendRequest): Promise<{ jobs: string[] }>
  openProject(): Promise<{ bytes: Uint8Array; path: string } | null>
  saveProject(bytes: Uint8Array, path?: string): Promise<string | null>
  /** Shows the image picker (File → Add Images…); empty if cancelled. */
  pickImages(): Promise<DroppedFile[]>
  recent(): Promise<string[]>
  openRecent(path: string): Promise<Uint8Array>
  /** The user's own materials, stored app-wide (not in projects). */
  materials(): Promise<Material[]>
  saveMaterial(m: Material): Promise<void>
  /** Converts HEIC/HEIF photos to PNG (Chromium cannot decode them); other files pass through. */
  readableImages(files: DroppedFile[]): Promise<{ files: DroppedFile[]; failed: string[] }>
  /** Downloads an image dragged or pasted in from a browser (http/https/data:image URL). */
  fetchImage(url: string): Promise<DroppedFile>
  // The on* subscriptions return a function that stops listening (effects unsubscribe on cleanup).
  /** Images opened from Finder (dropped on the app icon, or "Open With"). */
  onOpenFiles(cb: (files: DroppedFile[]) => void): () => void
  /** A project opened from Finder. */
  onOpenProject(cb: (project: { bytes: Uint8Array; path: string }) => void): () => void
  /** Whether the project has unsaved changes; closing the window asks first while it does. */
  setEdited(edited: boolean): void
  /** The window is closing (or the app quitting) with unsaved changes; reply with answerClose. */
  onCloseRequest(cb: () => void): () => void
  answerClose(ok: boolean): void
  /** A menu item was chosen, by click or shortcut. */
  onMenuCommand(cb: (command: MenuCommand) => void): () => void
  /** An update has downloaded and is installed on restart (or the next quit). */
  onUpdateReady(cb: (version: string) => void): () => void
  /** Restarts into the downloaded update; false while labels are being sent to the printer. */
  installUpdate(): Promise<boolean>
}

export const IPC = {
  queues: 'icolor:queues',
  queueState: 'icolor:queue-state',
  send: 'icolor:send',
  openProject: 'icolor:open-project',
  saveProject: 'icolor:save-project',
  pickImages: 'icolor:pick-images',
  recent: 'icolor:recent',
  openRecent: 'icolor:open-recent',
  openFiles: 'icolor:open-files',
  openProjectFile: 'icolor:open-project-file',
  materials: 'icolor:materials',
  saveMaterial: 'icolor:save-material',
  readableImages: 'icolor:readable-images',
  fetchImage: 'icolor:fetch-image',
  setEdited: 'icolor:set-edited',
  closeRequest: 'icolor:close-request',
  answerClose: 'icolor:answer-close',
  menuCommand: 'icolor:menu-command',
  updateReady: 'icolor:update-ready',
  installUpdate: 'icolor:install-update'
} as const
