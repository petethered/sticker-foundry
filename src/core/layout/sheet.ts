import { packLabels, type LayoutResult, type PackItem, type PageSpec } from './pack'

export interface SheetSettings {
  lengthMm: number
  sizing: 'auto' | 'fixed'
  minSizeMm: number
  allowRotate: boolean
  repeatToFill: boolean
}

export const DEFAULT_SHEET: SheetSettings = {
  lengthMm: 152.4,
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
}

export interface SheetResult {
  /** StickerSettings.heightMm (whole image height) to build each sticker at. */
  heights: Record<string, number>
  /** Equal-area side in mm; null in fixed mode. */
  sizeMm: number | null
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
 */
export function buildSheets(items: SheetItem[], sheet: SheetSettings, page: PageSpec): SheetResult {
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
  return { heights, sizeMm, layout: centerGroups(layout, page) }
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
