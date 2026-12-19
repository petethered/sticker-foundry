import { create } from 'zustand'
import { History } from '../../core/history'
import {
  expandQuantities,
  itemArea,
  oversizeFitHeight,
  packLabels,
  type LayoutResult,
  type PackItem,
  type PageSpec
} from '../../core/layout/pack'
import { footprintFromRaster, type Footprint } from '../../core/layout/footprint'
import {
  buildSheets,
  packSheetInstances,
  placeBuiltInGrid,
  type SheetResult,
  type SheetSettings
} from '../../core/layout/sheet'
import { PRESETS, type Material } from '../../core/materials'
import { loadProject as unzipProject, saveProject as zipProject } from '../../core/project/archive'
import { newProject, type Project } from '../../core/project/schema'
import {
  DEFAULT_SETTINGS,
  type ArtStats,
  type BuiltSticker,
  type StickerSettings
} from '../../core/sticker'
import { backgroundFormat, type Background } from '../../core/render/labelPdf'
import { shrunkToFitText } from './copy'
import { HEIC_FILE, storedExt } from '../../shared/images'
import { stickerWorkers } from './stickerPool'

export type Build =
  | { status: 'building' }
  | { status: 'ok'; pieces: BuiltSticker[] }
  | { status: 'error'; error: string }

/** Layout pieces are named `${stickerId}:${pieceIndex}`. */
export const pieceId = (stickerId: string, k: number): string => `${stickerId}:${k}`
export const stickerOfPiece = (id: string): string => id.slice(0, id.lastIndexOf(':'))

const EMPTY_LAYOUT: LayoutResult = { labels: [], unplaceable: [], usedPct: 0 }
/** Edits to the same control within this window become one undo step. */
const COALESCE_MS = 800

export interface StoreState {
  project: Project
  /** Original image bytes keyed by their path in the project file (images/…). */
  images: Map<string, Uint8Array>
  built: Map<string, Build>
  stats: Map<string, ArtStats | { error: string }>
  sheet: SheetResult | null
  layout: LayoutResult
  history: History<Project>
  selected: string | null
  selectedInstance: string | null
  /** Project file path once saved or opened. */
  path: string | null
  /** The project as last opened or saved; anything else is unsaved. Snapshots are immutable, so undoing back to it counts as clean. */
  savedProject: Project
  /** An action waiting on the unsaved-changes dialog. */
  pendingDiscard: { run: () => void; cancel?: () => void } | null
  /** Runs `run` now, or after the user saves or discards their unsaved changes. */
  unlessUnsaved(run: () => void, cancel?: () => void): void
  /** The unsaved-changes dialog's answer. */
  resolveDiscard(choice: 'save' | 'discard' | 'cancel'): Promise<void>
  /** Last project-file problem, shown as a banner. */
  notice: string | null
  /** The sticker the "Remove …?" dialog is asking about. */
  removing: string | null
  /** The print queue jobs go to. */
  queue: string
  setQueue(name: string): void
  /** The user's own materials (app-wide, with their calibration). */
  library: Material[]
  loadLibrary(): Promise<void>
  /** Adds images as stickers, converting HEIC photos first. */
  addFiles(files: { name: string; bytes: Uint8Array }[]): Promise<void>
  /** Splits each contact sheet into its stickers and adds them, one image each. */
  addContactSheets(files: { name: string; bytes: Uint8Array }[]): Promise<void>
  updateSettings(id: string | 'all', partial: Partial<StickerSettings>): void
  setQty(id: string, qty: number): void
  removeSticker(id: string): void
  /** Adds a copy of a sticker right after it, and selects the copy. */
  duplicateSticker(id: string): void
  /** Opens (id) or closes (null) the "Remove …?" dialog. */
  askRemove(id: string | null): void
  /** Sets (or with null, clears) the image printed across every label behind the stickers. */
  setBackground(file: { name: string; bytes: Uint8Array } | null): Promise<void>
  pin(instanceId: string, pinned: PackItem['pinned'] | null): void
  clearPins(): void
  setPage(partial: Partial<PageSpec>): void
  setSheet(partial: Partial<SheetSettings>): void
  update(
    partial: Partial<
      Pick<Project, 'layoutMode' | 'materialId' | 'colorMode' | 'copies' | 'mode' | 'setRepeats'>
    >
  ): void
  saveMaterial(m: Material): Promise<void>
  setProject(next: Project, coalesceKey?: string): void
  loadProject(project: Project, images: Map<string, Uint8Array>, path: string | null): void
  newProject(): void
  openBytes(bytes: Uint8Array, path: string): void
  /** Asks about unsaved changes, then shows the Open dialog. */
  openProject(): void
  /** Asks about unsaved changes, then opens a project from the recent list. */
  openRecent(path: string): void
  /** True once the project is written to disk. */
  save(saveAs?: boolean): Promise<boolean>
  select(id: string | null): void
  selectInstance(id: string | null): void
  setNotice(msg: string | null): void
  undo(): void
  redo(): void
  relayout(): void
}

/** True when the project has changes that are not in its file. */
export const isUnsaved = (s: Pick<StoreState, 'project' | 'savedProject'>): boolean =>
  s.project !== s.savedProject

/** Built-ins, then the user's library, then materials only this project carries (opened from another Mac). */
export const allMaterials = (p: Project, library: Material[]): Material[] => {
  const ids = new Set(library.map((m) => m.id))
  return [...PRESETS, ...library, ...(p.userMaterials as Material[]).filter((m) => !ids.has(m.id))]
}
export const currentMaterial = (p: Project, library: Material[]): Material =>
  allMaterials(p, library).find((m) => m.id === p.materialId) ?? PRESETS[0]

/** Longest side a sheet background is kept at, px: a 12 in label at 600 dpi is 7200 px long. */
const BACKGROUND_MAX_PX = 7200

/**
 * Bakes a background into the form the print PDF needs: turned upright (the PDF ignores a
 * photo's EXIF orientation, the screen doesn't), no larger than BACKGROUND_MAX_PX, and stored
 * as PNG (keeping transparency) or else as JPEG.
 */
async function bakeBackground(
  bytes: Uint8Array,
  png: boolean
): Promise<{ bytes: Uint8Array; ext: '.png' | '.jpg' }> {
  const bmp = await createImageBitmap(new Blob([bytes as BlobPart]), {
    imageOrientation: 'from-image'
  })
  const k = Math.min(1, BACKGROUND_MAX_PX / Math.max(bmp.width, bmp.height))
  const canvas = new OffscreenCanvas(Math.round(bmp.width * k), Math.round(bmp.height * k))
  const g = canvas.getContext('2d')!
  g.imageSmoothingQuality = 'high'
  g.drawImage(bmp, 0, 0, canvas.width, canvas.height)
  bmp.close()
  const blob = await canvas.convertToBlob(
    png ? { type: 'image/png' } : { type: 'image/jpeg', quality: 0.92 }
  )
  return { bytes: new Uint8Array(await blob.arrayBuffer()), ext: png ? '.png' : '.jpg' }
}

/** The files as the app can decode them (HEIC photos converted), and the names it couldn't read. */
async function decodableFiles(
  files: { name: string; bytes: Uint8Array }[]
): Promise<{ files: { name: string; bytes: Uint8Array }[]; failed: string[] }> {
  if (!files.some((f) => HEIC_FILE.test(f.name))) return { files, failed: [] }
  return window.icolor.readableImages(files)
}

const unreadableText = (names: string[]): string =>
  `Could not read ${names.join(', ')}. Try exporting it as PNG or JPEG.`

const newId = (): string => Math.random().toString(36).slice(2, 10)
const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e))

/** The label every sticker must fit on: in Sheet mode one sheet long, else the project's page. */
export function fitPage(project: Project): PageSpec {
  return project.layoutMode === 'sheet'
    ? { ...project.page, length: { mode: 'fixed', mm: project.sheet.lengthMm } }
    : project.page
}

/** Least bleed over a sheet background, mm: the rim runs this far past the cut, so a cut a little off never shows background on the sticker. */
export const BACKGROUND_BLEED_MM = 1

/** A sticker's own settings, with the bleed raised to BACKGROUND_BLEED_MM over a sheet background. */
function ownSettings(project: Project, s: Project['stickers'][number]): StickerSettings {
  return project.background && s.settings.bleedMm < BACKGROUND_BLEED_MM
    ? { ...s.settings, bleedMm: BACKGROUND_BLEED_MM }
    : s.settings
}

/** True when the sheet builder picks every sticker's size (auto sizing, or a grid). */
export const sheetPicksSize = (project: Project): boolean =>
  project.layoutMode === 'sheet' &&
  (project.sheet.style !== 'auto' || project.sheet.sizing === 'auto')

/** In auto-sized Sheet mode and grids, stickers are built at the size the sheet builder picked. */
function effectiveSettings(
  project: Project,
  sheet: SheetResult | null,
  s: Project['stickers'][number]
): StickerSettings | null {
  const own = ownSettings(project, s)
  if (project.layoutMode !== 'sheet') return own
  const joined = { ...own, pieces: 'join' as const }
  if (!sheetPicksSize(project)) return joined
  const h = sheet?.heights[s.id]
  return h ? { ...joined, heightMm: h } : null
}

/** The project's sheet background as the printer takes it, if it has one and its image is loaded. */
export function backgroundOf(
  project: Project,
  images: Map<string, Uint8Array>
): Background | undefined {
  const bytes = project.background && images.get(project.background.image)
  return bytes ? { bytes, format: backgroundFormat(project.background!.image) } : undefined
}

const footprints = new WeakMap<BuiltSticker, Footprint>()
/** A built piece's printed area for shape-aware packing, worked out once per build. */
export function footprintOf(piece: BuiltSticker): Footprint {
  let fp = footprints.get(piece)
  if (!fp)
    footprints.set(piece, (fp = footprintFromRaster(piece.raster, piece.widthMm, piece.heightMm)))
  return fp
}

/** Free mode: pack every built piece by quantity and set repeats, keeping pins. */
export function freeLayout(project: Project, built: Map<string, Build>): LayoutResult {
  const pieces: Parameters<typeof expandQuantities>[0] = []
  for (const s of project.stickers) {
    const b = built.get(s.id)
    if (b?.status !== 'ok') continue
    b.pieces.forEach((p, k) =>
      pieces.push({
        stickerId: pieceId(s.id, k),
        wMm: p.widthMm,
        hMm: p.heightMm,
        shape: footprintOf(p),
        fixedTurn: s.settings.turnLocked,
        qty: s.qty
      })
    )
  }
  const items = expandQuantities(pieces, project.setRepeats).map((it) =>
    project.pins[it.instanceId] ? { ...it, pinned: project.pins[it.instanceId] } : it
  )
  return items.length ? packLabels(items, project.page) : EMPTY_LAYOUT
}

/** Sheet mode: the instances buildSheets chose, re-packed at their built sizes. */
function sheetLayout(
  project: Project,
  built: Map<string, Build>,
  sheet: SheetResult | null
): LayoutResult {
  if (!sheet) return EMPTY_LAYOUT
  if (sheet.grid) return gridSheetLayout(project, built, sheet)
  const items: PackItem[] = []
  for (const p of sheet.layout.labels.flatMap((l) => l.placed)) {
    const b = built.get(p.stickerId)
    if (b?.status !== 'ok') continue
    const piece = b.pieces[0]
    items.push({
      instanceId: `${pieceId(p.stickerId, 0)}#${p.instanceId}`,
      stickerId: pieceId(p.stickerId, 0),
      wMm: piece.widthMm,
      hMm: piece.heightMm,
      shape: footprintOf(piece),
      fixedTurn: project.stickers.find((s) => s.id === p.stickerId)?.settings.turnLocked
    })
  }
  const unplaceable = sheet.layout.unplaceable.map(asPiece)
  if (items.length === 0) return { ...EMPTY_LAYOUT, unplaceable }
  const r = packSheetInstances(items, project.sheet, project.page)
  return { ...r, unplaceable: [...unplaceable, ...r.unplaceable] }
}

/** A sheet plan's unplaceable entry, renamed from its sticker to that sticker's single piece. */
const asPiece = <T extends { instanceId: string }>(u: T): T => ({
  ...u,
  instanceId: pieceId(u.instanceId, 0)
})

/** Grid sheets: every built sticker centered in the cell the plan gave it. */
function gridSheetLayout(
  project: Project,
  built: Map<string, Build>,
  sheet: SheetResult
): LayoutResult {
  const r = placeBuiltInGrid(
    sheet,
    (p) => {
      const b = built.get(p.stickerId)
      if (b?.status !== 'ok') return null
      const piece = b.pieces[0]
      const id = pieceId(p.stickerId, 0)
      return {
        instanceId: `${id}#${p.instanceId}`,
        stickerId: id,
        wMm: piece.widthMm,
        hMm: piece.heightMm,
        areaMm2: itemArea({ wMm: piece.widthMm, hMm: piece.heightMm, shape: footprintOf(piece) })
      }
    },
    project.page
  )
  // the plan's own entries are named by sticker; ones found here already by piece
  const planned = new Set(sheet.layout.unplaceable.map((u) => u.instanceId))
  return {
    ...r,
    unplaceable: r.unplaceable.map((u) => (planned.has(u.instanceId) ? asPiece(u) : u))
  }
}

export const useStore = create<StoreState>((set, get) => {
  const builtKeys = new Map<string, string>()
  const statsKeys = new Map<string, string>()
  let lastEdit = { key: '', at: 0 }

  const startBuild = (
    s: Project['stickers'][number],
    settings: StickerSettings,
    bytes: Uint8Array
  ): void => {
    const key = JSON.stringify([s.image, settings])
    if (builtKeys.get(s.id) === key) return
    builtKeys.set(s.id, key)
    set({ built: new Map(get().built).set(s.id, { status: 'building' }) })
    stickerWorkers
      .build(bytes, settings)
      .then((pieces) => ({ status: 'ok' as const, pieces }))
      .catch((e: unknown) => ({ status: 'error' as const, error: errorText(e) }))
      .then((result) => {
        if (builtKeys.get(s.id) !== key) return // superseded by a newer build
        set({ built: new Map(get().built).set(s.id, result) })
        if (result.status === 'ok') builtFor.set(s.id, settings)
        if (result.status === 'ok' && fitOversized(s.id, settings, result.pieces)) return
        if (result.status === 'ok' && refineFromBuild(s, settings, result.pieces[0])) return
        get().relayout()
      })
  }

  /** How many times in a row each sticker has been shrunk to fit (bounded to avoid loops); reset when its height is set by hand or a project opens. */
  const shrinks = new Map<string, number>()
  /** The settings each sticker's current build was made with. */
  const builtFor = new Map<string, StickerSettings>()

  /**
   * Fits every built sticker to the label. Builds catch a sticker that grew; this catches a
   * label that shrank (another material, a shorter sheet), which rebuilds nothing.
   * Returns true when a sticker was shrunk (and syncBuilds has run again).
   */
  const fitAll = (): boolean => {
    for (const s of get().project.stickers) {
      const b = get().built.get(s.id)
      const settings = builtFor.get(s.id)
      if (b?.status === 'ok' && settings && fitOversized(s.id, settings, b.pieces)) return true
    }
    return false
  }

  /**
   * A sticker too big for the label is shrunk to the largest size that fits, with a notice. The
   * change joins the edit that made it too big (or the opened project), so Undo doesn't bring
   * back a size that can't print. Returns true when it changed the project.
   */
  const fitOversized = (id: string, settings: StickerSettings, pieces: BuiltSticker[]): boolean => {
    const { project, history } = get()
    if (sheetPicksSize(project)) return false
    const sticker = project.stickers.find((s) => s.id === id)
    if (!sticker || sticker.settings.heightMm !== settings.heightMm) return false
    const height = oversizeFitHeight(
      settings.heightMm,
      pieces.map((p) => ({ wMm: p.widthMm, hMm: p.heightMm })),
      settings.rimMm + settings.bleedMm,
      fitPage(project),
      settings.turnLocked
    )
    const tries = shrinks.get(id) ?? 0
    if (height === null || height >= settings.heightMm || tries >= 3) {
      shrinks.delete(id)
      return false
    }
    shrinks.set(id, tries + 1)
    const next = {
      ...project,
      stickers: project.stickers.map((s) =>
        s.id === id ? { ...s, settings: { ...s.settings, heightMm: height } } : s
      )
    }
    history.replace(next)
    set({
      project: next,
      notice: shrunkToFitText(sticker.name, height)
    })
    syncBuilds()
    return true
  }

  /** How many times each image's estimate has been corrected from a real build (bounded to avoid loops). */
  const refinements = new Map<string, number>()

  /**
   * Sheet mode: the 150 px pre-pass can misjudge an image's art box (fine detail, scattered small
   * parts). Once a sticker is built, measure its real art box and, if the estimate was off by more
   * than 1%, correct it and re-plan the sheet. Returns true when a re-plan was started.
   */
  const refineFromBuild = (
    s: Project['stickers'][number],
    settings: StickerSettings,
    piece: BuiltSticker
  ): boolean => {
    const { project, stats } = get()
    if (project.layoutMode !== 'sheet') return false
    const est = stats.get(s.id)
    if (!est || 'error' in est) return false
    const pad = settings.rimMm + settings.bleedMm
    const w = piece.widthMm - 2 * pad,
      h = piece.heightMm - 2 * pad
    if (w <= 0 || h <= 0) return false
    const measured = { ...est, aspect: w / h, heightFrac: h / settings.heightMm }
    const off = Math.max(
      Math.abs(measured.aspect / est.aspect - 1),
      Math.abs(measured.heightFrac / est.heightFrac - 1)
    )
    const tries = refinements.get(s.id) ?? 0
    if (off <= 0.01 || tries >= 3) return false
    refinements.set(s.id, tries + 1)
    set({ stats: new Map(stats).set(s.id, measured) })
    syncBuilds()
    return true
  }

  /** Sheet mode, auto size: measure every image, then size them together. */
  const syncSheet = (): void => {
    const { project, images } = get()
    if (project.layoutMode !== 'sheet') {
      if (get().sheet) set({ sheet: null })
      return
    }
    for (const s of project.stickers) {
      const { heightMm: _h, ...rest } = s.settings
      void _h
      const key = JSON.stringify([s.image, rest])
      if (statsKeys.get(s.id) === key) continue
      statsKeys.set(s.id, key)
      refinements.delete(s.id)
      const bytes = images.get(s.image)
      if (!bytes) continue
      stickerWorkers
        .stats(bytes, { ...s.settings, pieces: 'join' })
        .then((st): ArtStats | { error: string } => st)
        .catch((e: unknown) => ({ error: errorText(e) }))
        .then((st) => {
          if (statsKeys.get(s.id) !== key) return
          set({ stats: new Map(get().stats).set(s.id, st) })
          syncBuilds()
        })
    }
    const ready = project.stickers.filter((s) => {
      const st = get().stats.get(s.id)
      return st && !('error' in st)
    })
    const items = ready.map((s) => {
      const st = get().stats.get(s.id) as ArtStats
      const own = ownSettings(project, s)
      return {
        stickerId: s.id,
        ...st,
        padMm: own.rimMm + own.bleedMm,
        fixedHeightMm: s.settings.heightMm,
        fixedTurn: s.settings.turnLocked
      }
    })
    set({ sheet: items.length ? buildSheets(items, project.sheet, project.page) : null })
  }

  /** Starts builds for stickers whose image or effective settings changed; drops removed ones. */
  const syncBuilds = (): void => {
    syncSheet()
    const { project, images, sheet } = get()
    const ids = new Set(project.stickers.map((s) => s.id))
    for (const m of [builtKeys, statsKeys, builtFor, shrinks])
      for (const id of [...m.keys()]) if (!ids.has(id)) m.delete(id)
    for (const s of project.stickers) {
      const bytes = images.get(s.image)
      if (!bytes) {
        set({
          built: new Map(get().built).set(s.id, {
            status: 'error',
            error: `The image for "${s.name}" is missing.`
          })
        })
        continue
      }
      const st = get().stats.get(s.id)
      if (project.layoutMode === 'sheet' && st && 'error' in st) {
        set({ built: new Map(get().built).set(s.id, { status: 'error', error: st.error }) })
        continue
      }
      const settings = effectiveSettings(project, sheet, s)
      if (settings) startBuild(s, settings, bytes)
      else if (!get().built.has(s.id))
        set({ built: new Map(get().built).set(s.id, { status: 'building' }) })
    }
    const built = new Map(get().built)
    for (const id of [...built.keys()]) if (!ids.has(id)) built.delete(id)
    const stats = new Map(get().stats)
    for (const id of [...stats.keys()]) if (!ids.has(id)) stats.delete(id)
    set({ built, stats })
    if (fitAll()) return
    get().relayout()
  }

  const initial = newProject()
  return {
    project: initial,
    images: new Map(),
    built: new Map(),
    stats: new Map(),
    sheet: null,
    layout: EMPTY_LAYOUT,
    history: new History(initial),
    selected: null,
    selectedInstance: null,
    path: null,
    savedProject: initial,
    pendingDiscard: null,
    notice: null,
    removing: null,
    askRemove: (removing) => set({ removing }),
    unlessUnsaved(run, cancel) {
      if (isUnsaved(get())) set({ pendingDiscard: { run, cancel } })
      else run()
    },
    async resolveDiscard(choice) {
      const pending = get().pendingDiscard
      set({ pendingDiscard: null })
      if (!pending) return
      if (choice === 'discard' || (choice === 'save' && (await get().save()))) pending.run()
      else pending.cancel?.()
    },
    queue: '',
    setQueue: (queue) => set({ queue }),
    library: [],
    async loadLibrary() {
      try {
        set({ library: await window.icolor.materials() })
      } catch (e) {
        set({ notice: `Could not read your saved materials: ${errorText(e)}` })
      }
    },

    setProject(next, coalesceKey) {
      const now = Date.now()
      const h = get().history
      if (coalesceKey && coalesceKey === lastEdit.key && now - lastEdit.at < COALESCE_MS)
        h.replace(next)
      else h.push(next)
      lastEdit = { key: coalesceKey ?? '', at: now }
      set({ project: next })
      syncBuilds()
    },

    loadProject(project, images, path) {
      // Materials a project carries from another Mac join this Mac's library.
      const known = new Set(get().library.map((m) => m.id))
      for (const m of project.userMaterials as Material[])
        if (!known.has(m.id)) void get().saveMaterial(m)
      builtKeys.clear()
      builtFor.clear()
      shrinks.clear()
      statsKeys.clear()
      lastEdit = { key: '', at: 0 }
      set({
        project,
        images,
        built: new Map(),
        stats: new Map(),
        sheet: null,
        history: new History(project),
        selected: project.stickers[0]?.id ?? null,
        selectedInstance: null,
        path,
        savedProject: project,
        notice: null,
        removing: null
      })
      syncBuilds()
    },

    newProject: () => get().loadProject(newProject(), new Map(), null),

    openBytes(bytes, path) {
      try {
        const { project, images } = unzipProject(bytes)
        get().loadProject(project, images, path)
      } catch (e) {
        set({ notice: `Could not open ${path.split('/').pop()}: ${errorText(e)}` })
      }
    },

    openProject() {
      get().unlessUnsaved(
        () =>
          void window.icolor
            .openProject()
            .then((r) => r && get().openBytes(r.bytes, r.path))
            .catch((e: unknown) => set({ notice: `Could not open the project: ${errorText(e)}` }))
      )
    },

    openRecent(path) {
      get().unlessUnsaved(
        () =>
          void window.icolor
            .openRecent(path)
            .then((bytes) => get().openBytes(bytes, path))
            .catch((e: unknown) =>
              set({ notice: `Could not open ${path.split('/').pop()}: ${errorText(e)}` })
            )
      )
    },

    async save(saveAs = false) {
      const { project, images, path } = get()
      const used = new Map(
        [...images].filter(
          ([k]) => k === project.background?.image || project.stickers.some((s) => s.image === k)
        )
      )
      const material = currentMaterial(project, get().library)
      const snapshot = { ...project, userMaterials: material.builtIn ? [] : [material] }
      try {
        const saved = await window.icolor.saveProject(
          zipProject(snapshot, used),
          saveAs ? undefined : (path ?? undefined)
        )
        if (!saved) return false
        set({ path: saved, savedProject: project, notice: null })
        return true
      } catch (e) {
        set({ notice: `Could not save: ${errorText(e)}` })
        return false
      }
    },

    async addFiles(dropped) {
      const { files, failed } = await decodableFiles(dropped)
      if (failed.length) set({ notice: unreadableText(failed) })
      const { project, images } = get()
      const nextImages = new Map(images)
      const added: Project['stickers'] = []
      const height = project.stickers[0]?.settings.heightMm ?? DEFAULT_SETTINGS.heightMm
      for (const f of files) {
        const id = newId()
        const image = `images/${id}${storedExt(f.name)}`
        nextImages.set(image, f.bytes)
        added.push({
          id,
          name: f.name,
          image,
          settings: { ...DEFAULT_SETTINGS, heightMm: height },
          qty: 1
        })
      }
      if (added.length === 0) return
      set({ images: nextImages, selected: added[0].id })
      get().setProject({ ...project, stickers: [...project.stickers, ...added] })
    },

    async addContactSheets(sheets) {
      const { files, failed } = await decodableFiles(sheets)
      // every problem goes into one notice, so one sheet's doesn't hide another's
      const problems = failed.length ? [unreadableText(failed)] : []
      const pieces: { name: string; bytes: Uint8Array }[] = []
      const empty: string[] = []
      for (const sheet of files) {
        try {
          const pngs = await stickerWorkers.split(sheet.bytes)
          if (pngs.length === 0) empty.push(sheet.name)
          const base = sheet.name.replace(/\.[^.]+$/, '')
          pngs.forEach((bytes, k) => pieces.push({ name: `${base} ${k + 1}.png`, bytes }))
        } catch (e) {
          problems.push(`Could not split ${sheet.name}: ${errorText(e)}`)
        }
      }
      if (empty.length)
        problems.push(
          `Found no stickers in ${empty.join(', ')}. Try Add images to use it as one sticker.`
        )
      if (problems.length) set({ notice: problems.join(' ') })
      await get().addFiles(pieces)
    },

    async setBackground(file) {
      if (!file) {
        get().setProject({ ...get().project, background: null })
        return
      }
      let picked = file
      if (HEIC_FILE.test(file.name)) {
        const r = await window.icolor.readableImages([file])
        if (r.failed.length || !r.files[0]) {
          set({ notice: `Could not read ${file.name}. Try exporting it as PNG or JPEG.` })
          return
        }
        picked = r.files[0]
      }
      try {
        const { bytes, ext } = await bakeBackground(picked.bytes, /\.png$/i.test(file.name))
        const image = `images/background-${newId()}${ext}`
        set({ images: new Map(get().images).set(image, bytes) })
        get().setProject({ ...get().project, background: { image, name: file.name } })
      } catch (e) {
        set({ notice: `Could not use ${file.name} as the background: ${errorText(e)}` })
      }
    },

    updateSettings(id, partial) {
      const { project } = get()
      if ('heightMm' in partial)
        for (const s of project.stickers) if (id === 'all' || s.id === id) shrinks.delete(s.id)
      const stickers = project.stickers.map((s) =>
        id === 'all' || s.id === id ? { ...s, settings: { ...s.settings, ...partial } } : s
      )
      get().setProject({ ...project, stickers }, `settings:${id}:${Object.keys(partial).join(',')}`)
    },

    setQty(id, qty) {
      const { project } = get()
      get().setProject(
        {
          ...project,
          stickers: project.stickers.map((s) =>
            s.id === id ? { ...s, qty: Math.max(0, Math.round(qty)) } : s
          )
        },
        `qty:${id}`
      )
    },

    removeSticker(id) {
      const { project, selected } = get()
      const pins = Object.fromEntries(
        Object.entries(project.pins).filter(([k]) => !k.startsWith(`${id}:`))
      )
      set({ selected: selected === id ? null : selected })
      get().setProject({ ...project, stickers: project.stickers.filter((s) => s.id !== id), pins })
    },

    duplicateSticker(id) {
      const { project } = get()
      const at = project.stickers.findIndex((s) => s.id === id)
      if (at < 0) return
      const src = project.stickers[at]
      const copy = {
        ...src,
        id: newId(),
        name: src.name.replace(/(\.[^.]+)?$/, ' copy$1'),
        settings: { ...src.settings }
      }
      const stickers = [...project.stickers]
      stickers.splice(at + 1, 0, copy)
      set({ selected: copy.id, selectedInstance: null })
      get().setProject({ ...project, stickers })
    },

    pin(instanceId, pinned) {
      const { project } = get()
      if (project.layoutMode === 'sheet') return // the sheet builder places stickers
      const pins = { ...project.pins }
      if (pinned) pins[instanceId] = pinned
      else delete pins[instanceId]
      get().setProject({ ...project, pins })
    },

    clearPins: () => get().setProject({ ...get().project, pins: {} }),
    setPage: (partial) =>
      get().setProject(
        { ...get().project, page: { ...get().project.page, ...partial } },
        `page:${Object.keys(partial).join(',')}`
      ),
    setSheet: (partial) =>
      get().setProject(
        { ...get().project, sheet: { ...get().project.sheet, ...partial } },
        `sheet:${Object.keys(partial).join(',')}`
      ),
    update: (partial) =>
      get().setProject(
        { ...get().project, ...partial },
        `project:${Object.keys(partial).join(',')}`
      ),

    async saveMaterial(m) {
      const library = get().library
      set({
        library: library.some((u) => u.id === m.id)
          ? library.map((u) => (u.id === m.id ? m : u))
          : [...library, m]
      })
      if (get().project.materialId !== m.id)
        get().setProject({ ...get().project, materialId: m.id }, `material:${m.id}`)
      try {
        await window.icolor.saveMaterial(m)
      } catch (e) {
        set({ notice: `Could not save the material "${m.name}": ${errorText(e)}` })
      }
    },

    select(id) {
      // Keep the label's selection only if it is a copy of the sticker now picked in the list.
      const { selectedInstance, layout } = get()
      const placed = layout.labels
        .flatMap((l) => l.placed)
        .find((p) => p.instanceId === selectedInstance)
      set({
        selected: id,
        selectedInstance:
          placed && stickerOfPiece(placed.stickerId) === id ? selectedInstance : null
      })
    },
    selectInstance(id) {
      // Picking a copy on the label also picks its sticker in the list.
      const placed = id
        ? get()
            .layout.labels.flatMap((l) => l.placed)
            .find((p) => p.instanceId === id)
        : undefined
      set(
        placed
          ? { selectedInstance: id, selected: stickerOfPiece(placed.stickerId) }
          : { selectedInstance: id }
      )
    },
    setNotice: (notice) => set({ notice }),

    undo() {
      lastEdit = { key: '', at: 0 }
      set({ project: get().history.undo() })
      syncBuilds()
    },
    redo() {
      lastEdit = { key: '', at: 0 }
      set({ project: get().history.redo() })
      syncBuilds()
    },

    relayout() {
      const { project, built, sheet } = get()
      set({
        layout:
          project.layoutMode === 'sheet'
            ? sheetLayout(project, built, sheet)
            : freeLayout(project, built)
      })
    }
  }
})
