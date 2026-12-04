import type { Mask, Rgba } from '../types'
import { cropImage, downscale } from './finish'
import { removeFlatBackground } from './background'
import { featureTransform } from './distance'
import { closeMask, componentBounds, emptyMask, fillHoles, labelComponents } from './mask'

/**
 * Splitting a contact sheet (many stickers in one image) into one image per sticker.
 *
 * 1. **Cells:** a recursive XY-cut. A row (or column) of one flat color across the whole region
 *    is a gutter: grid lines and colored gutters are cut out at any width, which removes grid
 *    lines, card frames and dark margins. The region's own background splits it only where the
 *    gap is wide enough to separate stickers.
 * 2. **Stickers:** inside each cell, pixels that differ from the cell's background are grouped
 *    across small gaps. Leftovers of lines and card corners at the cell's edge are dropped.
 *    Pieces much smaller than the largest sticker on the sheet go with the sticker nearest to
 *    them when it is close (whiskers, a thrown toy), and are left out otherwise.
 * 3. **Crops:** each sticker is cropped from the full-size image with a margin. Everything but
 *    its art and the art's anti-aliased edge is painted the background color (or made
 *    transparent), so the crop reads to the sticker pipeline as one image on a flat background.
 */

/** The sheet is analyzed at no more than this many px on its longer side. */
const ANALYSIS_MAX_PX = 1200
/** How far past a line to look, as a share of the region, to tell a separator from a shape. */
const PROBE_SHARE = 0.01
/** Max channel difference for two pixels to count as the same flat color. */
const FLAT_TOLERANCE = 28
/** Share of a row that may differ from its main color and still count as flat (noise, dust). */
const FLAT_OUTLIERS = 0.015
/**
 * A pixel differs from the background (is art) beyond this max channel difference. High enough
 * that an old sticker border's faint outline and shadow are not art, so stickers set close
 * together stay apart; pale art inside an outline comes back when holes are filled.
 */
const CONTENT_TOLERANCE = 64
/**
 * Parts closer than this share of the sheet's longer side are grouped. Small, so stickers set
 * close together stay apart; smaller bits further off are attached afterwards (ATTACH_SHARE).
 */
const GROUP_SHARE = 0.005
/** A small piece this close (share of the longer side) to a sticker's art goes with it. */
const ATTACH_SHARE = 0.03
/** Background gaps narrower than this share of the sheet's longer side are not cut. */
const MIN_GAP_SHARE = 0.012
/**
 * A cell's sides that meet a grid line or gutter are pulled in by this share of the longer side:
 * a line that isn't perfectly straight leaves a sliver of it along the edge.
 */
const CELL_INSET_SHARE = 0.008
/** Edge leftovers are smaller than this share of their cell (see withoutEdgeJunk). */
const EDGE_JUNK_SHARE = 0.04
/** A leftover at a side not met by a line is also no thicker than this share of the longer side. */
const SLIVER_SHARE = 0.008
/** Pieces smaller than this share of the sheet's largest sticker are dropped (dots, sparkles). */
const MIN_STICKER_SHARE = 0.1
/** Flat background left around each sticker's art in its crop, as a share of the longer side. */
const MARGIN_SHARE = 0.02
/**
 * Pixels this close to a sticker's art (analysis px) keep their color: the anti-aliased edge.
 * Anything further out (an old white border, its faint outline, soft shadows, leftovers of card
 * frames) becomes flat background, which the sticker pipeline then removes cleanly.
 */
const FRINGE_PX = 2
/** Alpha below this is transparent. */
const ALPHA_CUT = 128

type Box = { x0: number; y0: number; x1: number; y1: number }
/** What a row or column of a region is, for the XY-cut. */
const CONTENT = 0,
  BG_LINE = 1,
  COLOR_LINE = 2
/** A region of the XY-cut, with the sides that meet a cut-out line or gutter. */
type Cell = Box & { lines: { top: boolean; bottom: boolean; left: boolean; right: boolean } }
/** A flat color, or null for transparent. */
type Color = [number, number, number] | null

export interface SheetPiece {
  /** Where the crop sits in the source image, px (for callers that need its position). */
  box: Box
  image: Rgba
}

const transparent = (d: Uint8ClampedArray, i: number): boolean => d[i * 4 + 3] < ALPHA_CUT

function sameColor(d: Uint8ClampedArray, i: number, c: Color, tol: number): boolean {
  if (c === null) return transparent(d, i)
  if (transparent(d, i)) return false
  return (
    Math.abs(d[i * 4] - c[0]) <= tol &&
    Math.abs(d[i * 4 + 1] - c[1]) <= tol &&
    Math.abs(d[i * 4 + 2] - c[2]) <= tol
  )
}

/** The most common color among pixels `idx` (16-level buckets, averaged), or null if mostly transparent. */
function dominantColor(d: Uint8ClampedArray, idx: Iterable<number>): Color {
  const buckets = new Map<number, number[]>()
  let clear = 0,
    n = 0
  for (const i of idx) {
    n++
    if (transparent(d, i)) {
      clear++
      continue
    }
    const key = ((d[i * 4] >> 4) << 8) | ((d[i * 4 + 1] >> 4) << 4) | (d[i * 4 + 2] >> 4)
    const e = buckets.get(key) ?? [0, 0, 0, 0]
    e[0]++
    e[1] += d[i * 4]
    e[2] += d[i * 4 + 1]
    e[3] += d[i * 4 + 2]
    buckets.set(key, e)
  }
  let top = [0, 0, 0, 0]
  for (const e of buckets.values()) if (e[0] > top[0]) top = e
  if (clear >= top[0] || n === 0) return null
  return [top[1] / top[0], top[2] / top[0], top[3] / top[0]]
}

function* borderOf(b: Box, w: number): Generator<number> {
  for (let x = b.x0; x < b.x1; x++) {
    yield b.y0 * w + x
    yield (b.y1 - 1) * w + x
  }
  for (let y = b.y0 + 1; y < b.y1 - 1; y++) {
    yield y * w + b.x0
    yield y * w + b.x1 - 1
  }
}

function* lineOf(b: Box, w: number, axis: 'row' | 'col', k: number): Generator<number> {
  if (axis === 'row') for (let x = b.x0; x < b.x1; x++) yield k * w + x
  else for (let y = b.y0; y < b.y1; y++) yield y * w + k
}

/** The line's flat color, or undefined when it isn't flat. */
function flatColor(img: Rgba, b: Box, axis: 'row' | 'col', k: number): Color | undefined {
  const c = dominantColor(img.data, lineOf(b, img.width, axis, k))
  let off = 0
  const len = axis === 'row' ? b.x1 - b.x0 : b.y1 - b.y0
  const allowed = Math.floor(len * FLAT_OUTLIERS)
  for (const i of lineOf(b, img.width, axis, k))
    if (!sameColor(img.data, i, c, FLAT_TOLERANCE) && ++off > allowed) return undefined
  return c
}

const sameFlat = (a: Color, b: Color): boolean =>
  a === null || b === null
    ? a === b
    : Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2])) <=
      FLAT_TOLERANCE

/** Splits `b` along one axis at gutters. A single band equal to `b` means no cut. */
function cutAlong(img: Rgba, b: Cell, axis: 'row' | 'col', minGap: number): Cell[] {
  const bg = dominantColor(img.data, borderOf(b, img.width))
  const [from, to] = axis === 'row' ? [b.y0, b.y1] : [b.x0, b.x1]
  // gutter[k]: CONTENT, BG_LINE (flat, background color) or COLOR_LINE (flat, another color)
  const gutter = new Uint8Array(to - from)
  const colors: Color[] = []
  for (let k = from; k < to; k++) {
    const c = flatColor(img, b, axis, k)
    if (c !== undefined) gutter[k - from] = sameFlat(c, bg) ? BG_LINE : COLOR_LINE
    colors.push(c ?? null)
  }
  // A line of another color is not a separator when the content on both sides of it, right
  // beside it and a little way off, is mostly that color too: that is the widest row across a
  // flat-colored shape. A gutter fails one of the four: beside it there may be rounded card
  // corners of its color, and further off a card interior of its color, but not both.
  const probe = Math.max(2, Math.round(PROBE_SHARE * gutter.length))
  const mostly = (k: number, c: Color): boolean => {
    if (k < 0 || k >= gutter.length) return false
    let n = 0,
      len = 0
    for (const i of lineOf(b, img.width, axis, from + k)) {
      len++
      if (sameColor(img.data, i, c, FLAT_TOLERANCE)) n++
    }
    return n > len / 2
  }
  // Runs of gutter lines are cut out when they hold a line of another color (a grid line, a
  // dark gutter), touch the end of the region (a margin), or are at least minGap wide.
  // A band's side that meets a line is marked: a sliver of the line may remain there.
  const bands: Cell[] = []
  let start = 0,
    lineBefore = axis === 'row' ? b.lines.top : b.lines.left
  const band = (s: number, e: number, lineAfter: boolean): void => {
    if (e <= s) return
    const lines =
      axis === 'row'
        ? { ...b.lines, top: lineBefore, bottom: lineAfter }
        : { ...b.lines, left: lineBefore, right: lineAfter }
    bands.push(
      axis === 'row'
        ? { ...b, y0: from + s, y1: from + e, lines }
        : { ...b, x0: from + s, x1: from + e, lines }
    )
  }
  for (let s = 0; s < gutter.length;) {
    if (gutter[s] === CONTENT) {
      s++
      continue
    }
    let e = s,
      line = false
    let lineColor: Color = null
    for (; e < gutter.length && gutter[e] !== CONTENT; e++)
      if (gutter[e] === COLOR_LINE) [line, lineColor] = [true, colors[e]]
    const whole = line && s === 0 && e === gutter.length
    const shape = line && [s - 1, s - 1 - probe, e, e + probe].every((k) => mostly(k, lineColor))
    if (whole || shape) {
      s = e // part of a shape, not a separator
      continue
    }
    if (line || s === 0 || e === gutter.length || e - s >= minGap) {
      band(start, s, line)
      start = e
      lineBefore = line
    }
    s = e
  }
  band(start, gutter.length, axis === 'row' ? b.lines.bottom : b.lines.right)
  return bands
}

/** Recursive XY-cut: the cells left when no flat row or column remains to cut. */
function xyCut(img: Rgba, b: Cell, minGap: number, depth = 0): Cell[] {
  if (depth > 12 || b.x1 - b.x0 < 3 || b.y1 - b.y0 < 3) return [b]
  for (const axis of ['row', 'col'] as const) {
    const bands = cutAlong(img, b, axis, minGap)
    const same =
      bands.length === 1 &&
      bands[0].x0 === b.x0 &&
      bands[0].x1 === b.x1 &&
      bands[0].y0 === b.y0 &&
      bands[0].y1 === b.y1
    if (!same) return bands.flatMap((s) => xyCut(img, s, minGap, depth + 1))
  }
  return [b]
}

/** A piece of art found in a cell. */
type CellPiece = {
  cell: Box
  bg: Color
  /** Component labels over the cell (cell-local, row-major). */
  labels: Int32Array
  label: number
  /** Bounds in analysis-image coordinates. */
  box: Box
  area: number
}

/**
 * The art in one cell: what differs clearly from the background color and, on a flat
 * background, is out of reach of a flood fill from the cell's edge. The flood takes soft drop
 * shadows and the color test takes faint outlines of old borders; either would otherwise join
 * stickers set close together.
 */
function artIn(img: Rgba, cell: Box, bg: Color): Mask {
  const w = cell.x1 - cell.x0,
    h = cell.y1 - cell.y0
  const crop = cropImage(img, cell.x0, cell.y0, cell.x1, cell.y1)
  const cleared = bg && removeFlatBackground(crop, FLAT_TOLERANCE)
  const art = emptyMask(w, h)
  for (let i = 0; i < art.data.length; i++)
    art.data[i] =
      (!cleared || cleared.data[i * 4 + 3] >= ALPHA_CUT) &&
      !sameColor(crop.data, i, bg, CONTENT_TOLERANCE)
        ? 1
        : 0
  return art
}

/**
 * Drops what is left of grid lines, frames and card corners at a cell's edge: pieces smaller
 * than EDGE_JUNK_SHARE of the cell that touch a side met by a line, or that touch any side and
 * are no thicker than `sliverPx` (a strip of a gutter). Art can touch a side cut tight against
 * background, so a solid small piece there stays.
 */
function withoutEdgeJunk(m: Mask, lines: Cell['lines'], sliverPx: number): Mask {
  const { width: w, height: h } = m
  const { labels, count, areas } = labelComponents(m)
  const boxes = componentBounds(labels, count, w, h)
  const junk = new Uint8Array(count + 1)
  const check = (i: number, lineSide: boolean): void => {
    const k = labels[i]
    if (!k || areas[k] >= EDGE_JUNK_SHARE * w * h) return
    const b = boxes[k]
    if (lineSide || Math.min(b.x1 - b.x0, b.y1 - b.y0) <= sliverPx) junk[k] = 1
  }
  for (let x = 0; x < w; x++) {
    check(x, lines.top)
    check((h - 1) * w + x, lines.bottom)
  }
  for (let y = 0; y < h; y++) {
    check(y * w, lines.left)
    check(y * w + w - 1, lines.right)
  }
  const out = emptyMask(w, h)
  for (let i = 0; i < out.data.length; i++) out.data[i] = m.data[i] && !junk[labels[i]] ? 1 : 0
  return out
}

/** Content pieces in one cell, grouped across small gaps, without edge leftovers. */
function piecesIn(img: Rgba, cell: Cell, groupPx: number, sliverPx: number): CellPiece[] {
  const w = cell.x1 - cell.x0,
    h = cell.y1 - cell.y0
  // A cell cut from a framed card can keep a little of the frame; the card color is what
  // most of its edge is.
  const bg = dominantColor(img.data, borderOf(cell, img.width))
  const content = artIn(img, cell, bg)
  // Leftovers of lines, frames and card corners go before holes are filled: a card's edge
  // ring would otherwise fill in as one big piece.
  const grouped = closeMask(fillHoles(withoutEdgeJunk(content, cell.lines, sliverPx)), groupPx)
  const { labels, count, areas } = labelComponents(grouped)
  const boxes = componentBounds(labels, count, w, h)
  const out: CellPiece[] = []
  for (let k = 1; k <= count; k++) {
    const bx = boxes[k]
    out.push({
      cell,
      bg,
      labels,
      label: k,
      box: { x0: bx.x0 + cell.x0, y0: bx.y0 + cell.y0, x1: bx.x1 + cell.x0, y1: bx.y1 + cell.y0 },
      area: areas[k]
    })
  }
  return out
}

/** Marks a piece's pixels in the analysis-sized `owner` map with `id`. */
function markOwner(owner: Int32Array, sheetW: number, p: CellPiece, id: number): void {
  const cw = p.cell.x1 - p.cell.x0
  for (let y = p.box.y0; y < p.box.y1; y++)
    for (let x = p.box.x0; x < p.box.x1; x++)
      if (p.labels[(y - p.cell.y0) * cw + x - p.cell.x0] === p.label) owner[y * sheetW + x] = id
}

/** Pixels that belong to some sticker. */
function ownerMask(owner: Int32Array, w: number, h: number): Mask {
  const m = emptyMask(w, h)
  for (let i = 0; i < owner.length; i++) m.data[i] = owner[i] >= 0 ? 1 : 0
  return m
}

/**
 * Gives each small piece to the sticker whose art comes nearest to it, if that is within
 * `attachPx` (whiskers, a thrown toy), marking it in `owner`; farther ones are left out.
 */
function attachSmall(
  size: { width: number; height: number },
  owner: Int32Array,
  small: CellPiece[],
  kept: CellPiece[],
  attachPx: number
): void {
  const w = size.width
  const { dist, nearest } = featureTransform(ownerMask(owner, w, size.height))
  for (const p of small) {
    let best = -1,
      bestD = attachPx
    const cw = p.cell.x1 - p.cell.x0
    for (let y = p.box.y0; y < p.box.y1; y++)
      for (let x = p.box.x0; x < p.box.x1; x++) {
        const i = y * w + x
        if (p.labels[(y - p.cell.y0) * cw + x - p.cell.x0] === p.label && dist[i] <= bestD)
          [best, bestD] = [owner[nearest[i]], dist[i]]
      }
    if (best < 0) continue
    markOwner(owner, w, p, best)
    const to = kept[best]
    to.box = {
      x0: Math.min(to.box.x0, p.box.x0),
      y0: Math.min(to.box.y0, p.box.y0),
      x1: Math.max(to.box.x1, p.box.x1),
      y1: Math.max(to.box.y1, p.box.y1)
    }
  }
}

/** Reading order: rows of pieces that overlap vertically, top to bottom, each left to right. */
function readingOrder<T extends { box: Box }>(pieces: T[]): T[] {
  const sorted = [...pieces].sort((a, b) => a.box.y0 - b.box.y0)
  const rows: T[][] = []
  for (const p of sorted) {
    const row = rows.at(-1)
    const rowBottom = row ? Math.min(...row.map((q) => q.box.y1)) : -1
    if (row && p.box.y0 < rowBottom - (p.box.y1 - p.box.y0) / 3) row.push(p)
    else rows.push([p])
  }
  return rows.flatMap((r) => r.sort((a, b) => a.box.x0 - b.box.x0))
}

/**
 * Crops sticker `p.id` from the full-size image with a margin. A pixel keeps its color when it is
 * the sticker's art or that art's edge (the nearest art is this sticker's, so a neighbor's edge
 * in the crop is painted over); everything else becomes the background color.
 */
function cropPiece(
  src: Rgba,
  img: Rgba,
  p: CellPiece & { id: number },
  owner: Int32Array,
  near: { dist: Float32Array; nearest: Int32Array },
  marginPx: number
): SheetPiece {
  const k = img.width / src.width
  const box: Box = {
    x0: Math.max(0, p.box.x0 - marginPx),
    y0: Math.max(0, p.box.y0 - marginPx),
    x1: Math.min(img.width, p.box.x1 + marginPx),
    y1: Math.min(img.height, p.box.y1 + marginPx)
  }
  const full: Box = {
    x0: Math.floor(box.x0 / k),
    y0: Math.floor(box.y0 / k),
    x1: Math.min(src.width, Math.ceil(box.x1 / k)),
    y1: Math.min(src.height, Math.ceil(box.y1 / k))
  }
  const fw = full.x1 - full.x0,
    fh = full.y1 - full.y0
  const out: Rgba = { width: fw, height: fh, data: new Uint8ClampedArray(fw * fh * 4) }
  const fill = p.bg ? [...p.bg.map(Math.round), 255] : [0, 0, 0, 0]
  for (let y = 0; y < fh; y++) {
    const ay = Math.min(img.height - 1, Math.floor((y + full.y0) * k))
    for (let x = 0; x < fw; x++) {
      const ai = ay * img.width + Math.min(img.width - 1, Math.floor((x + full.x0) * k))
      const o = (y * fw + x) * 4
      if (near.dist[ai] <= FRINGE_PX && owner[near.nearest[ai]] === p.id) {
        const s = ((y + full.y0) * src.width + x + full.x0) * 4
        out.data.set(src.data.subarray(s, s + 4), o)
      } else out.data.set(fill, o)
    }
  }
  return { box: full, image: out }
}

/** Pulls in a cell's sides that meet a line, past any sliver of it. */
const insetCell = (c: Cell, inset: number): Cell => ({
  x0: c.x0 + (c.lines.left ? inset : 0),
  y0: c.y0 + (c.lines.top ? inset : 0),
  x1: c.x1 - (c.lines.right ? inset : 0),
  y1: c.y1 - (c.lines.bottom ? inset : 0),
  lines: c.lines
})

/**
 * Splits a contact sheet into one image per sticker, in reading order. Each image is cropped
 * from `src` at full resolution. Returns an empty list when nothing is found.
 */
export function splitContactSheet(src: Rgba): SheetPiece[] {
  const img = downscale(src, ANALYSIS_MAX_PX, ANALYSIS_MAX_PX)
  const long = Math.max(img.width, img.height)
  const groupPx = Math.max(2, GROUP_SHARE * long)
  const minGap = Math.max(3, Math.round(MIN_GAP_SHARE * long))
  const inset = Math.max(1, Math.round(CELL_INSET_SHARE * long))
  const none = { top: false, bottom: false, left: false, right: false }
  const sheet = { x0: 0, y0: 0, x1: img.width, y1: img.height, lines: none }
  const found = xyCut(img, sheet, minGap)
    .map((c) => insetCell(c, inset))
    .filter((c) => c.x1 - c.x0 >= 3 && c.y1 - c.y0 >= 3)
    .flatMap((cell) => piecesIn(img, cell, groupPx, Math.max(2, SLIVER_SHARE * long)))
  if (found.length === 0) return []
  const largest = Math.max(...found.map((p) => p.area))
  const kept = found.filter((p) => p.area >= MIN_STICKER_SHARE * largest)
  const small = found.filter((p) => p.area < MIN_STICKER_SHARE * largest)
  // owner: for each analysis pixel, the index in `kept` of the sticker whose art it is, or -1
  const owner = new Int32Array(img.width * img.height).fill(-1)
  kept.forEach((p, id) => markOwner(owner, img.width, p, id))
  attachSmall(img, owner, small, kept, ATTACH_SHARE * long)
  const near = featureTransform(ownerMask(owner, img.width, img.height))
  const marginPx = Math.max(2, Math.round(MARGIN_SHARE * long))
  return readingOrder(kept.map((p, id) => ({ ...p, id }))).map((p) =>
    cropPiece(src, img, p, owner, near, marginPx)
  )
}
