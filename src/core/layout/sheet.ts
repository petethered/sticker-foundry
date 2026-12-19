import {
  packLabels,
  pageLength,
  usedPct,
  type LayoutResult,
  type PackItem,
  type PageSpec,
  type Placed
} from './pack'

/** How a sheet is laid out: packed as tightly as fits, or a grid of equal cells 2 or 3 across. */
export type SheetStyle = 'auto' | 'grid-2' | 'grid-3'

export interface SheetSettings {
  lengthMm: number
  style: SheetStyle
  sizing: 'auto' | 'fixed'
  minSizeMm: number
  allowRotate: boolean
  repeatToFill: boolean
}

export const DEFAULT_SHEET: SheetSettings = {
  lengthMm: 152.4,
  style: 'auto',
  sizing: 'auto',
  minSizeMm: 19.05,
  allowRotate: false,
  repeatToFill: false
}

export interface SheetItem {
  stickerId: string
  /** Art bounding box width / height (from artStats). */
  aspect: number
  /** Art pixels / art bounding box pixels. */
  fillRatio: number
  /** Art bounding box height / whole image height. */
  heightFrac: number
  /** Rim + bleed, mm. */
  padMm: number
  /** The sticker's own heightMm, used in fixed sizing. */
  fixedHeightMm: number
  /** The user set this sticker's turn: never turned 90° to fit. */
  fixedTurn?: boolean
}

export interface SheetResult {
  /** StickerSettings.heightMm (whole image height) to build each sticker at. */
  heights: Record<string, number>
  /** Equal-area side in mm; null in fixed mode and grids. */
  sizeMm: number | null
  /** A grid's cell size and count per sheet; null when packed. */
  grid: { wMm: number; hMm: number; perSheet: number } | null
  layout: LayoutResult
}

const MAX_INSTANCES = 500
const SEARCH_STEP_MM = 0.1

/** Art height for an equal-area side `s`: the art covers s² of visible area. */
const artHeight = (it: SheetItem, s: number): number => s / Math.sqrt(it.aspect * it.fillRatio)

/** Room left when sizing, so stickers built a little larger than estimated still fit the planned sheets. */
const SIZING_MARGIN = 0.02
/** Downward search step (multiplicative) before refining. */
const SCAN_STEP = 0.97

/** Packing box (art + rim + bleed) for an art height, with the sizing margin. */
function box(it: SheetItem, artH: number, instanceId: string): PackItem {
  const k = 1 + SIZING_MARGIN
  return {
    instanceId,
    stickerId: it.stickerId,
    fixedTurn: it.fixedTurn,
    wMm: (artH * it.aspect + 2 * it.padMm) * k,
    hMm: (artH + 2 * it.padMm) * k
  }
}

function centerGroups(layout: LayoutResult, page: PageSpec): LayoutResult {
  const labels = layout.labels.map((l) => {
    if (l.placed.length === 0) return l
    const minX = Math.min(...l.placed.map((p) => p.xMm)),
      maxX = Math.max(...l.placed.map((p) => p.xMm + p.wMm))
    const minY = Math.min(...l.placed.map((p) => p.yMm)),
      maxY = Math.max(...l.placed.map((p) => p.yMm + p.hMm))
    const dx = page.printableWidthMm / 2 - (minX + maxX) / 2
    const dy = l.lengthMm / 2 - (minY + maxY) / 2
    return { ...l, placed: l.placed.map((p) => ({ ...p, xMm: p.xMm + dx, yMm: p.yMm + dy })) }
  })
  return { ...layout, labels }
}

/**
 * Sticker sheets: one of each image on fixed-length sheets.
 * Auto: the largest equal-area size where everything fits on the sheet count needed at the minimum size.
 * Fixed: each sticker at its own height. Optionally repeat round-robin to fill, then center each sheet's group.
 * Grid styles (2 or 3 across): see buildGrid.
 */
export function buildSheets(items: SheetItem[], sheet: SheetSettings, page: PageSpec): SheetResult {
  if (sheet.style !== 'auto') return buildGrid(items, sheet, page)
  const fixedPage: PageSpec = { ...page, length: { mode: 'fixed', mm: sheet.lengthMm } }
  const opts = { allowRotate: sheet.allowRotate }
  const pack = (boxes: PackItem[]): LayoutResult => packLabels(boxes, fixedPage, opts)

  let artH: Record<string, number>
  let sizeMm: number | null = null
  let layout: LayoutResult
  if (sheet.sizing === 'fixed') {
    artH = Object.fromEntries(items.map((it) => [it.stickerId, it.fixedHeightMm * it.heightFrac]))
    layout = pack(items.map((it) => box(it, artH[it.stickerId], it.stickerId)))
  } else {
    const at = (s: number): LayoutResult =>
      pack(items.map((it) => box(it, artHeight(it, s), it.stickerId)))
    const atMin = at(sheet.minSizeMm)
    const n = atMin.labels.length
    const ok = (r: LayoutResult): boolean => r.unplaceable.length === 0 && r.labels.length <= n
    let lo = sheet.minSizeMm
    let best = atMin
    if (ok(atMin)) {
      // Packing is not monotonic in size, so walk down from the largest conceivable size to the first
      // that fits, then refine between it and the step above.
      const usableW = page.printableWidthMm - 2 * page.edgeMm
      let hi = Math.sqrt(usableW * sheet.lengthMm)
      for (let s = hi; s > sheet.minSizeMm; s *= SCAN_STEP) {
        const r = at(s)
        if (ok(r)) {
          lo = s
          best = r
          break
        }
        hi = s
      }
      while (hi - lo > SEARCH_STEP_MM) {
        const mid = (lo + hi) / 2
        const r = at(mid)
        if (ok(r)) {
          lo = mid
          best = r
        } else hi = mid
      }
    }
    sizeMm = lo
    artH = Object.fromEntries(items.map((it) => [it.stickerId, artHeight(it, lo)]))
    layout = best
  }

  if (sheet.repeatToFill && items.length > 0 && layout.unplaceable.length === 0) {
    const n = layout.labels.length
    const boxes = items.map((it) => box(it, artH[it.stickerId], it.stickerId))
    const exhausted = new Set<number>()
    let copies = 0
    for (
      let k = 0;
      boxes.length < MAX_INSTANCES && exhausted.size < items.length;
      k = (k + 1) % items.length
    ) {
      if (exhausted.has(k)) continue
      const it = items[k]
      const trial = [...boxes, box(it, artH[it.stickerId], `${it.stickerId}#${++copies}`)]
      const r = pack(trial)
      if (r.unplaceable.length === 0 && r.labels.length <= n) {
        boxes.push(trial[trial.length - 1])
        layout = r
      } else exhausted.add(k)
    }
  }

  const heights = Object.fromEntries(
    items.map((it) => [it.stickerId, artH[it.stickerId] / it.heightFrac])
  )
  return { heights, sizeMm, grid: null, layout: centerGroups(layout, page) }
}

/**
 * Packs already-built stickers (real sizes) onto fixed-length sheets and centers each group.
 * Used after buildSheets sized them from estimates, so the final layout matches the rasters.
 */
export function packSheetInstances(
  items: PackItem[],
  sheet: SheetSettings,
  page: PageSpec
): LayoutResult {
  const fixedPage: PageSpec = { ...page, length: { mode: 'fixed', mm: sheet.lengthMm } }
  return centerGroups(packLabels(items, fixedPage, { allowRotate: sheet.allowRotate }), page)
}

/** Least space between grid cells, mm (the page gap if that is wider). */
export const GRID_GUTTER_MM = 2

type Cell = { x: number; y: number; w: number; h: number }

/**
 * A grid's cells, top row first: `across` equal columns over the usable width, and as many rows
 * as keep the cells closest to square, GRID_GUTTER_MM (or the page gap, if wider) apart.
 */
export function gridCells(across: number, lengthMm: number, page: PageSpec): Cell[] {
  const g = Math.max(GRID_GUTTER_MM, page.gapMm)
  const usableW = page.printableWidthMm - 2 * page.edgeMm
  const usableL = pageLength({ ...page, length: { mode: 'fixed', mm: lengthMm } }) - 2 * page.edgeMm
  const w = (usableW - (across - 1) * g) / across
  const rows = Math.max(1, Math.round((usableL + g) / (w + g)))
  const h = (usableL - (rows - 1) * g) / rows
  const cells: Cell[] = []
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < across; c++)
      cells.push({ x: page.edgeMm + c * (w + g), y: page.edgeMm + r * (h + g), w, h })
  return cells
}

/** Art height filling a cell, and whether it fills it better turned sideways (unless its turn is fixed). */
function cellFit(it: SheetItem, cell: Cell): { artH: number; rotation: 0 | 90 } {
  const k = 1 + SIZING_MARGIN
  const fit = (w: number, h: number): number =>
    Math.min((w / k - 2 * it.padMm) / it.aspect, h / k - 2 * it.padMm)
  const upright = fit(cell.w, cell.h),
    sideways = it.fixedTurn ? -Infinity : fit(cell.h, cell.w)
  return sideways > upright ? { artH: sideways, rotation: 90 } : { artH: upright, rotation: 0 }
}

/**
 * A grid: one sticker per cell, each as large as fits its cell (turned sideways when that's
 * larger), centered in it. Stickers fill the cells in order, then more sheets; with repeat to
 * fill, copies fill the last sheet's empty cells.
 */
function buildGrid(items: SheetItem[], sheet: SheetSettings, page: PageSpec): SheetResult {
  const across = sheet.style === 'grid-3' ? 3 : 2
  const cells = gridCells(across, sheet.lengthMm, page)
  const perSheet = cells.length
  const fits = items.map((it) => ({ it, ...cellFit(it, cells[0]) }))
  const ok = fits.filter((f) => f.artH > 0)
  const unplaceable = fits
    .filter((f) => f.artH <= 0)
    .map((f) => ({ instanceId: f.it.stickerId, reason: 'too-big-for-cell' as const }))
  const queue = ok.map((f) => ({ f, instanceId: f.it.stickerId }))
  if (sheet.repeatToFill && ok.length > 0) {
    const total = Math.min(MAX_INSTANCES, Math.ceil(ok.length / perSheet) * perSheet)
    for (let k = queue.length; k < total; k++) {
      const f = ok[k % ok.length]
      queue.push({ f, instanceId: `${f.it.stickerId}#${Math.floor(k / ok.length)}` })
    }
  }
  const labels: LayoutResult['labels'] = []
  queue.forEach(({ f, instanceId }, k) => {
    const label = Math.floor(k / perSheet)
    const cell = cells[k % perSheet]
    if (!labels[label]) labels[label] = { lengthMm: sheet.lengthMm, placed: [] }
    const b = box(f.it, f.artH, instanceId)
    const [w, h] = f.rotation ? [b.hMm, b.wMm] : [b.wMm, b.hMm]
    labels[label].placed.push({
      instanceId,
      stickerId: f.it.stickerId,
      label,
      xMm: cell.x + (cell.w - w) / 2,
      yMm: cell.y + (cell.h - h) / 2,
      rotation: f.rotation,
      wMm: w,
      hMm: h
    })
  })
  const heights = Object.fromEntries(ok.map((f) => [f.it.stickerId, f.artH / f.it.heightFrac]))
  return {
    heights,
    sizeMm: null,
    grid: { wMm: cells[0].w, hMm: cells[0].h, perSheet },
    layout: { labels, unplaceable, usedPct: usedPct(labels, page) }
  }
}

/** A built sticker standing in for one planned grid placement: its ids and real size. */
export interface BuiltInCell {
  instanceId: string
  stickerId: string
  wMm: number
  hMm: number
  /** Printed area, mm² (for the used share); the box when absent. */
  areaMm2?: number
}

/**
 * A grid sheet with built stickers: each is centered where the plan put it, at its real size and
 * the plan's turn, so a sticker built a little off its estimate stays in its own cell. One that
 * came out bigger than its cell is reported rather than printed over its neighbours. `built`
 * gives the sticker for a planned placement, or null while it isn't built.
 */
export function placeBuiltInGrid(
  plan: SheetResult,
  built: (p: Placed) => BuiltInCell | null,
  page: PageSpec
): LayoutResult {
  const cell = plan.grid!
  const unplaceable: LayoutResult['unplaceable'] = [...plan.layout.unplaceable]
  const area = new Map<string, number>()
  const labels = plan.layout.labels.map((l) => ({
    ...l,
    placed: l.placed.flatMap((p) => {
      const b = built(p)
      if (!b) return []
      const q = recenterInGrid(
        { ...p, instanceId: b.instanceId, stickerId: b.stickerId },
        b.wMm,
        b.hMm
      )
      if (q.wMm > cell.wMm + 1e-6 || q.hMm > cell.hMm + 1e-6) {
        unplaceable.push({ instanceId: b.instanceId, reason: 'too-big-for-cell' })
        return []
      }
      if (b.areaMm2 !== undefined) area.set(b.instanceId, b.areaMm2)
      return [q]
    })
  }))
  return { labels, unplaceable, usedPct: usedPct(labels, page, (p) => area.get(p.instanceId)) }
}

/** A planned placement moved to keep its center, at a built size `wMm` × `hMm` (unturned). */
export function recenterInGrid(planned: Placed, wMm: number, hMm: number): Placed {
  const [w, h] = planned.rotation ? [hMm, wMm] : [wMm, hMm]
  return {
    ...planned,
    xMm: planned.xMm + (planned.wMm - w) / 2,
    yMm: planned.yMm + (planned.hMm - h) / 2,
    wMm: w,
    hMm: h
  }
}
