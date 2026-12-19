import {
  CELL_MM,
  dilateFootprint,
  footprintAreaMm2,
  footprintSpans,
  OccupancyGrid,
  offGridFootprint,
  rectFootprint,
  rotateFootprint,
  TINY,
  type Footprint,
  type Spans
} from './footprint'
import {
  EDGE_MIN_MM,
  FEED_MM,
  MAX_LENGTH_MM,
  MIN_LENGTH_MM,
  PRINTABLE_WIDTH_MM,
  roundLengthMm
} from '../printer/device'

export interface PageSpec {
  printableWidthMm: number
  maxLengthMm: number
  edgeMm: number
  gapMm: number
  length: { mode: 'auto' } | { mode: 'fixed'; mm: number }
}

export const DEFAULT_PAGE: PageSpec = {
  printableWidthMm: PRINTABLE_WIDTH_MM,
  maxLengthMm: MAX_LENGTH_MM,
  edgeMm: EDGE_MIN_MM,
  gapMm: 2,
  length: { mode: 'auto' }
}

export interface PackItem {
  instanceId: string
  stickerId: string
  wMm: number
  hMm: number
  /** Printed area at rotation 0 (see footprintFromRaster); without one the item is a solid box. */
  shape?: Footprint
  /** Never turned 90° by the packer: mirrors StickerSettings.turnLocked. */
  fixedTurn?: boolean
  pinned?: { label: number; xMm: number; yMm: number; rotation: 0 | 90 }
}

export interface Placed {
  instanceId: string
  stickerId: string
  label: number
  xMm: number
  yMm: number
  rotation: 0 | 90
  /** Size as placed (swapped when rotated). */
  wMm: number
  hMm: number
}

/** Why a sticker can't be placed: too wide or long for the label, or (grids) too big for a cell. */
export type UnplaceableReason = 'too-wide' | 'too-long' | 'too-big-for-cell'

export interface LayoutResult {
  labels: { lengthMm: number; placed: Placed[] }[]
  unplaceable: { instanceId: string; reason: UnplaceableReason }[]
  usedPct: number
}

type Rect = { x: number; y: number; w: number; h: number }
const EPS = 1e-9

export function pageLength(page: PageSpec): number {
  return page.length.mode === 'fixed'
    ? Math.min(page.length.mm, page.maxLengthMm)
    : page.maxLengthMm
}

/** Free space in "inflated" coordinates: boxes are items grown by gap/2 per side. */
function initialFree(page: PageSpec): Rect {
  const g = page.gapMm / 2
  return {
    x: page.edgeMm - g,
    y: page.edgeMm - g,
    w: page.printableWidthMm - 2 * page.edgeMm + page.gapMm,
    h: pageLength(page) - 2 * page.edgeMm + page.gapMm
  }
}

const intersects = (a: Rect, b: Rect): boolean =>
  a.x < b.x + b.w - EPS && b.x < a.x + a.w - EPS && a.y < b.y + b.h - EPS && b.y < a.y + a.h - EPS
const contains = (a: Rect, b: Rect): boolean =>
  b.x >= a.x - EPS &&
  b.y >= a.y - EPS &&
  b.x + b.w <= a.x + a.w + EPS &&
  b.y + b.h <= a.y + a.h + EPS

/** MaxRects: removes `used` from every free rect it touches, keeping maximal rects only. */
function splitFree(free: Rect[], used: Rect): Rect[] {
  const next: Rect[] = []
  for (const f of free) {
    if (!intersects(f, used)) {
      next.push(f)
      continue
    }
    if (used.x > f.x + EPS) next.push({ x: f.x, y: f.y, w: used.x - f.x, h: f.h })
    if (used.x + used.w < f.x + f.w - EPS)
      next.push({ x: used.x + used.w, y: f.y, w: f.x + f.w - used.x - used.w, h: f.h })
    if (used.y > f.y + EPS) next.push({ x: f.x, y: f.y, w: f.w, h: used.y - f.y })
    if (used.y + used.h < f.y + f.h - EPS)
      next.push({ x: f.x, y: used.y + used.h, w: f.w, h: f.y + f.h - used.y - used.h })
  }
  return next.filter(
    (r, i) => !next.some((o, j) => j !== i && contains(o, r) && (!contains(r, o) || j < i))
  )
}

type Label = { free: Rect[]; placed: Placed[] }

/**
 * Best position for a w × h box: lowest bottom edge first (keeps labels short on the roll),
 * then Best-Short-Side-Fit, then leftmost.
 */
function bestFit(
  free: Rect[],
  w: number,
  h: number
): { x: number; y: number; score: number[] } | null {
  let best: { x: number; y: number; score: number[] } | null = null
  for (const f of free) {
    if (w > f.w + EPS || h > f.h + EPS) continue
    const score = [f.y + h, Math.min(f.w - w, f.h - h), f.x]
    if (
      !best ||
      score[0] < best.score[0] - EPS ||
      (Math.abs(score[0] - best.score[0]) <= EPS &&
        (score[1] < best.score[1] - EPS ||
          (Math.abs(score[1] - best.score[1]) <= EPS && score[2] < best.score[2])))
    )
      best = { x: f.x, y: f.y, score }
  }
  return best
}

/** Printed area in mm²: the footprint's when there is one, else the box. */
export const itemArea = (it: { wMm: number; hMm: number; shape?: Footprint }): number =>
  it.shape ? footprintAreaMm2(it.shape) : it.wMm * it.hMm

/** A packing before empty labels are dropped and lengths set. */
interface Packing {
  labels: Placed[][]
  unplaceable: LayoutResult['unplaceable']
  /** Pins that were honoured. */
  pinned: Set<string>
}

type ToPlace = { it: PackItem; fits: (0 | 90)[] }

/**
 * Size checks, in input order so problems are reported in the order the user added stickers.
 * Returns what can be laid out, largest first.
 */
function checkSizes(
  items: PackItem[],
  page: PageSpec,
  allowRotate: boolean,
  unplaceable: Packing['unplaceable']
): ToPlace[] {
  const usableW = page.printableWidthMm - 2 * page.edgeMm
  const usableL = pageLength(page) - 2 * page.edgeMm
  const toPlace: ToPlace[] = []
  for (const it of items) {
    const orientations: (0 | 90)[] = allowRotate && !it.fixedTurn ? [0, 90] : [0]
    const fits = orientations.filter((r) => (r ? it.hMm : it.wMm) <= usableW + EPS)
    if (fits.length === 0) unplaceable.push({ instanceId: it.instanceId, reason: 'too-wide' })
    else if (!fits.some((r) => (r ? it.wMm : it.hMm) <= usableL + EPS))
      unplaceable.push({ instanceId: it.instanceId, reason: 'too-long' })
    else toPlace.push({ it, fits })
  }
  return toPlace.sort((a, b) => b.it.wMm * b.it.hMm - a.it.wMm * a.it.hMm)
}

const pinnedPlace = (it: PackItem): Placed => {
  const p = it.pinned!
  return {
    instanceId: it.instanceId,
    stickerId: it.stickerId,
    label: p.label,
    xMm: p.xMm,
    yMm: p.yMm,
    rotation: p.rotation,
    wMm: p.rotation ? it.hMm : it.wMm,
    hMm: p.rotation ? it.wMm : it.hMm
  }
}

/** MaxRects over bounding boxes. */
function packRects(items: PackItem[], page: PageSpec, allowRotate: boolean): Packing {
  const g = page.gapMm
  const labels: Label[] = []
  const newLabel = (): Label => {
    const l = { free: [initialFree(page)], placed: [] }
    labels.push(l)
    return l
  }
  const unplaceable: Packing['unplaceable'] = []

  // A pin is kept only while it still fits inside the edge band and clears earlier pins;
  // otherwise (the sticker grew, was rotated, or the length changed) it is laid out normally.
  const keptPins: Placed[] = []
  const releasedPins = new Set<string>()
  for (const it of items) {
    if (!it.pinned) continue
    const rect = pinnedPlace(it)
    const clear = keptPins.every(
      (p) =>
        p.label !== rect.label ||
        rect.xMm >= p.xMm + p.wMm + g - EPS ||
        p.xMm >= rect.xMm + rect.wMm + g - EPS ||
        rect.yMm >= p.yMm + p.hMm + g - EPS ||
        p.yMm >= rect.yMm + rect.hMm + g - EPS
    )
    if (!insideUsable(rect, page, pageLength(page)) || !clear) {
      releasedPins.add(it.instanceId)
      continue
    }
    keptPins.push(rect)
    while (labels.length <= rect.label) newLabel()
    const label = labels[rect.label]
    label.placed.push(rect)
    label.free = splitFree(label.free, {
      x: rect.xMm - g / 2,
      y: rect.yMm - g / 2,
      w: rect.wMm + g,
      h: rect.hMm + g
    })
  }

  const toPlace = checkSizes(
    items.filter((it) => !it.pinned || releasedPins.has(it.instanceId)),
    page,
    allowRotate,
    unplaceable
  )
  for (const { it, fits } of toPlace) {
    const tryLabel = (
      label: Label
    ): { x: number; y: number; rot: 0 | 90; score: number[] } | null => {
      let best: { x: number; y: number; rot: 0 | 90; score: number[] } | null = null
      for (const rot of fits) {
        const w = rot ? it.hMm : it.wMm,
          h = rot ? it.wMm : it.hMm
        const f = bestFit(label.free, w + g, h + g)
        if (
          f &&
          (!best ||
            f.score[0] < best.score[0] - EPS ||
            (Math.abs(f.score[0] - best.score[0]) <= EPS && f.score[1] < best.score[1]))
        )
          best = { ...f, rot }
      }
      return best
    }
    let index = labels.findIndex((l) => tryLabel(l) !== null)
    if (index < 0) {
      newLabel()
      index = labels.length - 1
    }
    const label = labels[index]
    const spot = tryLabel(label)
    if (!spot) {
      unplaceable.push({ instanceId: it.instanceId, reason: 'too-long' })
      continue
    }
    const w = spot.rot ? it.hMm : it.wMm,
      h = spot.rot ? it.wMm : it.hMm
    label.placed.push({
      instanceId: it.instanceId,
      stickerId: it.stickerId,
      label: index,
      xMm: spot.x + g / 2,
      yMm: spot.y + g / 2,
      rotation: spot.rot,
      wMm: w,
      hMm: h
    })
    label.free = splitFree(label.free, { x: spot.x, y: spot.y, w: w + g, h: h + g })
  }
  return {
    labels: labels.map((l) => l.placed),
    unplaceable,
    pinned: new Set(keptPins.map((p) => p.instanceId))
  }
}

/** A footprint in one orientation, and the cells it keeps clear (the footprint grown by the gap). */
type Oriented = { fp: Footprint; keepOut: Spans }

/**
 * Shape-aware packing on a CELL_MM grid: each sticker's printed area, grown by the gap, must
 * miss everything already placed, so stickers nest into each other's hollows. Positions are
 * first-fit: lowest bottom edge, then leftmost.
 */
function packShapes(items: PackItem[], page: PageSpec, allowRotate: boolean): Packing {
  const e = page.edgeMm
  const W = Math.floor((page.printableWidthMm - 2 * e) / CELL_MM + TINY)
  const H = Math.floor((pageLength(page) - 2 * e) / CELL_MM + TINY)
  const gap = Math.ceil(page.gapMm / CELL_MM - TINY)
  const keepOutOf = (fp: Footprint): Spans => footprintSpans(dilateFootprint(fp, gap))
  const oriented = new Map<Footprint | string, Partial<Record<0 | 90, Oriented>>>()
  const orient = (it: PackItem, rot: 0 | 90): Oriented => {
    const key = it.shape ?? `${it.wMm}x${it.hMm}`
    const byRot = oriented.get(key) ?? {}
    oriented.set(key, byRot)
    if (!byRot[rot]) {
      const base = it.shape ?? rectFootprint(it.wMm, it.hMm)
      const fp = rot ? rotateFootprint(base, it.hMm) : base
      byRot[rot] = { fp, keepOut: keepOutOf(fp) }
    }
    return byRot[rot]!
  }
  const grids: OccupancyGrid[] = []
  /**
   * Per label, where each oriented footprint's scan may resume (y·(W+1) + x). Cells only ever
   * fill up, so a position once rejected stays rejected; this keeps many copies linear.
   */
  const resume: Map<Oriented, number>[] = []
  const labels: Placed[][] = []
  const newLabel = (): void => {
    grids.push(new OccupancyGrid(W, H))
    resume.push(new Map())
    labels.push([])
  }
  const unplaceable: Packing['unplaceable'] = []

  const pinned = new Set<string>()
  for (const it of items) {
    if (!it.pinned) continue
    const p = pinnedPlace(it)
    const fx = (p.xMm - e) / CELL_MM,
      fy = (p.yMm - e) / CELL_MM
    const cx = Math.floor(fx + TINY),
      cy = Math.floor(fy + TINY)
    const fp = offGridFootprint(orient(it, p.rotation).fp, fx - cx > TINY, fy - cy > TINY)
    while (grids.length <= p.label) newLabel()
    if (
      !insideUsable(p, page, pageLength(page)) ||
      !grids[p.label].clear(keepOutOf(fp), cx - gap, cy - gap)
    )
      continue
    grids[p.label].mark(fp, cx, cy)
    labels[p.label].push(p)
    pinned.add(it.instanceId)
  }

  const toPlace = checkSizes(
    items.filter((it) => !it.pinned || !pinned.has(it.instanceId)),
    page,
    allowRotate,
    unplaceable
  )
  /** Lowest bottom edge over the allowed turns, then leftmost; each turn's scan stops once it can't win. */
  const findSpot = (
    i: number,
    it: PackItem,
    fits: (0 | 90)[]
  ): { x: number; y: number; rot: 0 | 90 } | null => {
    const grid = grids[i]
    let best: { x: number; y: number; rot: 0 | 90; bottom: number } | null = null
    for (const rot of fits) {
      const form = orient(it, rot)
      const { fp, keepOut } = form
      const lastY = best ? Math.min(H - fp.h, best.bottom - fp.h) : H - fp.h
      const from = resume[i].get(form) ?? 0
      let stop = (lastY + 1) * (W + 1)
      search: for (let y = Math.floor(from / (W + 1)); y <= lastY; y++)
        for (let x = y === Math.floor(from / (W + 1)) ? from % (W + 1) : 0; x <= W - fp.w; x++) {
          if (best && y + fp.h === best.bottom && x >= best.x) {
            stop = y * (W + 1) + x
            break search
          }
          if (grid.clear(keepOut, x - gap, y - gap)) {
            best = { x, y, rot, bottom: y + fp.h }
            stop = y * (W + 1) + x
            break search
          }
        }
      resume[i].set(form, Math.max(from, stop))
    }
    return best
  }
  for (const { it, fits } of toPlace) {
    let index = -1
    let spot: ReturnType<typeof findSpot> = null
    for (let i = 0; i < grids.length && !spot; i++) if ((spot = findSpot(i, it, fits))) index = i
    if (!spot) {
      newLabel()
      index = grids.length - 1
      spot = findSpot(index, it, fits)
    }
    if (!spot) {
      unplaceable.push({ instanceId: it.instanceId, reason: 'too-long' })
      continue
    }
    grids[index].mark(orient(it, spot.rot).fp, spot.x, spot.y)
    labels[index].push({
      instanceId: it.instanceId,
      stickerId: it.stickerId,
      label: index,
      xMm: e + spot.x * CELL_MM,
      yMm: e + spot.y * CELL_MM,
      rotation: spot.rot,
      wMm: spot.rot ? it.hMm : it.wMm,
      hMm: spot.rot ? it.wMm : it.hMm
    })
  }
  return { labels, unplaceable, pinned }
}

/** More pins kept, then fewer problems, fewer labels, less roll. Ties go to `a`. */
function better(a: Packing, b: Packing): Packing {
  const used = (r: Packing): number => r.labels.filter((l) => l.length > 0).length
  const roll = (r: Packing): number =>
    r.labels.reduce((s, l) => s + Math.max(0, ...l.map((p) => p.yMm + p.hMm)), 0)
  const keys = (r: Packing): number[] => [-r.pinned.size, r.unplaceable.length, used(r), roll(r)]
  const ka = keys(a),
    kb = keys(b)
  for (let i = 0; i < ka.length; i++)
    if (Math.abs(ka[i] - kb[i]) > EPS) return ka[i] < kb[i] ? a : b
  return a
}

/**
 * Packs items onto as few labels as possible, pinned items first and untouched. Items with a
 * `shape` are also nested by their printed outline; the better of that and plain bounding-box
 * packing is kept, so shapes never make a layout worse.
 */
export function packLabels(
  items: PackItem[],
  page: PageSpec,
  opts: { allowRotate?: boolean } = {}
): LayoutResult {
  const allowRotate = opts.allowRotate ?? true
  const rects = packRects(items, page, allowRotate)
  const raw = items.some((it) => it.shape)
    ? better(packShapes(items, page, allowRotate), rects)
    : rects

  // Pins on far labels can leave labels with nothing on them; drop those and renumber.
  const used = raw.labels.filter((l) => l.length > 0)
  used.forEach((l, i) => l.forEach((p) => (p.label = i)))
  // A sticker alone on its label sits in the middle of the width, unless the user placed it.
  for (const l of used)
    if (l.length === 1 && !raw.pinned.has(l[0].instanceId))
      l[0].xMm = (page.printableWidthMm - l[0].wMm) / 2
  const out = used.map((placed) => {
    const bottom = Math.max(0, ...placed.map((p) => p.yMm + p.hMm))
    const lengthMm =
      page.length.mode === 'fixed'
        ? pageLength(page)
        : Math.min(page.maxLengthMm, roundLengthMm(Math.max(MIN_LENGTH_MM, bottom + page.edgeMm)))
    return { lengthMm, placed }
  })
  const areaOf = new Map(items.map((it) => [it.instanceId, itemArea(it)]))
  return {
    labels: out,
    unplaceable: raw.unplaceable,
    usedPct: usedPct(out, page, (p) => areaOf.get(p.instanceId))
  }
}

/**
 * Printed area as a share of the stock the labels use, feed included, in %. `areaOf` gives a
 * placed sticker's printed area; without one, its box counts.
 */
export function usedPct(
  labels: LayoutResult['labels'],
  page: PageSpec,
  areaOf: (p: Placed) => number | undefined = () => undefined
): number {
  const art = labels.reduce(
    (s, l) => s + l.placed.reduce((t, p) => t + (areaOf(p) ?? p.wMm * p.hMm), 0),
    0
  )
  const stock = labels.reduce((s, l) => s + (l.lengthMm + FEED_MM) * page.printableWidthMm, 0)
  return stock > 0 ? (art / stock) * 100 : 0
}

/** One pack item per copy: each sticker's qty, times the whole set repeated `setRepeats` times. */
export function expandQuantities(
  stickers: (Pick<PackItem, 'stickerId' | 'wMm' | 'hMm' | 'shape' | 'fixedTurn'> & {
    qty: number
  })[],
  setRepeats: number
): PackItem[] {
  const out: PackItem[] = []
  for (let r = 0; r < setRepeats; r++)
    for (const s of stickers)
      for (let k = 0; k < s.qty; k++)
        out.push({
          instanceId: `${s.stickerId}#${r}.${k}`,
          stickerId: s.stickerId,
          wMm: s.wMm,
          hMm: s.hMm,
          ...(s.shape && { shape: s.shape }),
          ...(s.fixedTurn && { fixedTurn: true })
        })
  return out
}

/** How many copies of one sticker fit on a single label ("fill label"). */
export function fillCount(
  item: { wMm: number; hMm: number; shape?: Footprint; fixedTurn?: boolean },
  page: PageSpec
): number {
  const usableArea =
    (page.printableWidthMm - 2 * page.edgeMm) * (pageLength(page) - 2 * page.edgeMm)
  const area = itemArea(item)
  const upper = Math.max(1, Math.ceil(usableArea / area))
  const fits = (n: number): boolean => {
    const r = packLabels(
      Array.from({ length: n }, (_, i) => ({ instanceId: `f${i}`, stickerId: 'f', ...item })),
      page
    )
    return r.unplaceable.length === 0 && r.labels.length === 1
  }
  if (!fits(1)) return 0
  let lo = 1,
    hi = upper
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    if (fits(mid)) lo = mid
    else hi = mid - 1
  }
  return lo
}

/** True when a placed rectangle sits inside the edge band of a label `lengthMm` long. */
export function insideUsable(
  r: { xMm: number; yMm: number; wMm: number; hMm: number },
  page: PageSpec,
  lengthMm: number
): boolean {
  const e = page.edgeMm
  return (
    r.xMm >= e - EPS &&
    r.yMm >= e - EPS &&
    r.xMm + r.wMm <= page.printableWidthMm - e + EPS &&
    r.yMm + r.hMm <= lengthMm - e + EPS
  )
}

/**
 * Scale factor that makes a w × h sticker fit one label of this page (fixed length or the
 * 12 in maximum), in whichever orientation allows it to be larger (upright only when its turn
 * is fixed), with 2% to spare.
 */
export function fitScale(wMm: number, hMm: number, page: PageSpec, fixedTurn = false): number {
  const w = page.printableWidthMm - 2 * page.edgeMm
  const l = pageLength(page) - 2 * page.edgeMm
  const upright = Math.min(w / wMm, l / hMm)
  return (fixedTurn ? upright : Math.max(upright, Math.min(w / hMm, l / wMm))) * 0.98
}

/** Share of the label width the Full Width button fills. */
export const FULL_WIDTH_SHARE = 0.9

/**
 * Art height that makes a sticker, rim and bleed included, FULL_WIDTH_SHARE of the label width.
 * `piece` is the sticker built at `artHeightMm`; `padMm` is its rim plus bleed on one side, which
 * does not scale with the art. Stops sooner when the sticker would outgrow the label's length.
 */
export function fullWidthArtHeight(
  artHeightMm: number,
  piece: { wMm: number; hMm: number },
  padMm: number,
  page: PageSpec
): number {
  const pad = 2 * padMm
  const artW = Math.max(EPS, piece.wMm - pad),
    artH = Math.max(EPS, piece.hMm - pad)
  const byWidth = (page.printableWidthMm * FULL_WIDTH_SHARE - pad) / artW
  const byLength = (pageLength(page) - 2 * page.edgeMm - pad) / artH
  return artHeightMm * Math.min(byWidth, byLength)
}

/** Share of the largest size that fits that an oversized sticker is shrunk to (rounding headroom). */
const FIT_SHARE = 0.99

/**
 * When a sticker is too big for one label of this page, in either orientation, the art height
 * that makes it the largest that fits (0.1 mm steps); null when it already fits. A sticker
 * whose turn is fixed (`fixedTurn`) only counts upright. `pieces` are
 * the sticker's pieces built at `artHeightMm`; `padMm` is the rim plus bleed on one side, which
 * does not scale with the art. Also null when even the rim and bleed alone don't fit.
 */
export function oversizeFitHeight(
  artHeightMm: number,
  pieces: { wMm: number; hMm: number }[],
  padMm: number,
  page: PageSpec,
  fixedTurn = false
): number | null {
  const w = page.printableWidthMm - 2 * page.edgeMm
  const l = pageLength(page) - 2 * page.edgeMm
  const fits = (p: { wMm: number; hMm: number }): boolean =>
    (p.wMm <= w + EPS && p.hMm <= l + EPS) || (!fixedTurn && p.hMm <= w + EPS && p.wMm <= l + EPS)
  if (pieces.every(fits)) return null
  const pad = 2 * padMm
  // the rim and bleed alone fill the label: no art size fits
  if (Math.min(w, l) - pad <= 0) return null
  const scale = Math.min(
    ...pieces.map((p) => {
      const artW = Math.max(EPS, p.wMm - pad),
        artH = Math.max(EPS, p.hMm - pad)
      const upright = Math.min((w - pad) / artW, (l - pad) / artH)
      const turned = Math.min((w - pad) / artH, (l - pad) / artW)
      return fixedTurn ? upright : Math.max(upright, turned)
    })
  )
  return Math.floor(artHeightMm * scale * FIT_SHARE * 10) / 10 || null
}
