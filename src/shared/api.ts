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
  recent(): Promise<string[]>
  openRecent(path: string): Promise<Uint8Array>
  /** The user's own materials, stored app-wide (not in projects). */
  materials(): Promise<Material[]>
  saveMaterial(m: Material): Promise<void>
  /** Converts HEIC/HEIF photos to PNG (Chromium cannot decode them); other files pass through. */
  readableImages(files: DroppedFile[]): Promise<{ files: DroppedFile[]; failed: string[] }>
  /** Downloads an image dragged or pasted in from a browser (http/https/data:image URL). */
  fetchImage(url: string): Promise<DroppedFile>
  /** Images opened from Finder (dropped on the app icon, or "Open With"). */
  onOpenFiles(cb: (files: DroppedFile[]) => void): void
  /** A project opened from Finder. */
  onOpenProject(cb: (project: { bytes: Uint8Array; path: string }) => void): void
  /** Whether the project has unsaved changes; closing the window asks first while it does. */
  setEdited(edited: boolean): void
  /** The window is closing (or the app quitting) with unsaved changes; reply with answerClose. */
  onCloseRequest(cb: () => void): void
  answerClose(ok: boolean): void
}

export const IPC = {
  queues: 'icolor:queues',
  queueState: 'icolor:queue-state',
  send: 'icolor:send',
  openProject: 'icolor:open-project',
  saveProject: 'icolor:save-project',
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
  answerClose: 'icolor:answer-close'
} as const
