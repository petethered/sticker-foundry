import type { Rgba } from '../types'

/** Grid cell for shape-aware packing, mm. */
export const CELL_MM = 0.5
/** Slack for snapping mm to cells. */
export const TINY = 1e-6

/**
 * Where a sticker prints (art, rim and bleed), on a CELL_MM grid anchored at its top-left.
 * A cell is set when any printed pixel touches it, so footprints never under-cover.
 */
export interface Footprint {
  w: number
  h: number
  data: Uint8Array
}

const cells = (mm: number): number => Math.max(1, Math.ceil(mm / CELL_MM - TINY))

/** A solid w × h mm footprint, for items that have no shape. */
export function rectFootprint(wMm: number, hMm: number): Footprint {
  const w = cells(wMm),
    h = cells(hMm)
  return { w, h, data: new Uint8Array(w * h).fill(1) }
}

/**
 * Footprint of a raster drawn at wMm × hMm: every cell an opaque pixel touches, with enclosed
 * holes filled, since the knife cuts only the outer line and a hole comes away with the sticker.
 */
export function footprintFromRaster(r: Rgba, wMm: number, hMm: number): Footprint {
  const w = cells(wMm),
    h = cells(hMm)
  const data = new Uint8Array(w * h)
  const sx = wMm / r.width / CELL_MM,
    sy = hMm / r.height / CELL_MM
  for (let py = 0; py < r.height; py++) {
    const y0 = Math.floor(py * sy),
      y1 = Math.min(h - 1, Math.floor((py + 1) * sy - TINY))
    let px = 0
    while (px < r.width) {
      if (r.data[(py * r.width + px) * 4 + 3] === 0) {
        px++
        continue
      }
      const start = px
      while (px < r.width && r.data[(py * r.width + px) * 4 + 3] !== 0) px++
      const x0 = Math.floor(start * sx),
        x1 = Math.min(w - 1, Math.floor(px * sx - TINY))
      for (let y = y0; y <= y1; y++) data.fill(1, y * w + x0, y * w + x1 + 1)
    }
  }
  fillEnclosed(data, w, h)
  return { w, h, data }
}

/** Sets every empty cell that can't reach the border through empty cells. */
function fillEnclosed(data: Uint8Array, w: number, h: number): void {
  const outside = new Uint8Array(w * h)
  const stack: number[] = []
  const visit = (i: number): void => {
    if (data[i] || outside[i]) return
    outside[i] = 1
    stack.push(i)
  }
  for (let x = 0; x < w; x++) {
    visit(x)
    visit((h - 1) * w + x)
  }
  for (let y = 0; y < h; y++) {
    visit(y * w)
    visit(y * w + w - 1)
  }
  while (stack.length) {
    const i = stack.pop()!
    const x = i % w
    if (x > 0) visit(i - 1)
    if (x < w - 1) visit(i + 1)
    if (i >= w) visit(i - w)
    if (i < w * (h - 1)) visit(i + w)
  }
  for (let i = 0; i < data.length; i++) if (!outside[i]) data[i] = 1
}

/**
 * The footprint turned 90° the way the layout turns stickers: (x, y) → (hMm − y, x).
 * hMm is rarely a whole number of cells, so a cell can land across two; both are set.
 */
export function rotateFootprint(fp: Footprint, hMm: number): Footprint {
  const w = fp.h,
    h = fp.w
  const data = new Uint8Array(w * h)
  for (let cy = 0; cy < fp.h; cy++) {
    const x0 = Math.max(0, Math.floor((hMm - (cy + 1) * CELL_MM) / CELL_MM + TINY))
    const x1 = Math.min(w - 1, Math.ceil((hMm - cy * CELL_MM) / CELL_MM - TINY) - 1)
    for (let cx = 0; cx < fp.w; cx++)
      if (fp.data[cy * fp.w + cx]) for (let x = x0; x <= x1; x++) data[cx * w + x] = 1
  }
  return { w, h, data }
}

/** Grows a footprint by `g` cells on every side (square), so its origin moves to (−g, −g). */
export function dilateFootprint(fp: Footprint, g: number): Footprint {
  if (g <= 0) return fp
  const w = fp.w + 2 * g,
    h = fp.h + 2 * g
  const across = new Uint8Array(w * fp.h)
  for (let y = 0; y < fp.h; y++)
    for (let x = 0; x < fp.w; x++)
      if (fp.data[y * fp.w + x]) across.fill(1, y * w + x, y * w + x + 2 * g + 1)
  const data = new Uint8Array(w * h)
  for (let y = 0; y < fp.h; y++)
    for (let x = 0; x < w; x++)
      if (across[y * w + x]) for (let k = 0; k <= 2 * g; k++) data[(y + k) * w + x] = 1
  return { w, h, data }
}

/**
 * The footprint of a sticker placed a fraction of a cell off the grid: the union of the
 * footprint shifted by 0 and 1 cell in each direction that is off.
 */
export function offGridFootprint(fp: Footprint, offX: boolean, offY: boolean): Footprint {
  if (!offX && !offY) return fp
  const w = fp.w + (offX ? 1 : 0),
    h = fp.h + (offY ? 1 : 0)
  const data = new Uint8Array(w * h)
  for (let y = 0; y < fp.h; y++)
    for (let x = 0; x < fp.w; x++) {
      if (!fp.data[y * fp.w + x]) continue
      for (let dy = 0; dy <= (offY ? 1 : 0); dy++)
        for (let dx = 0; dx <= (offX ? 1 : 0); dx++) data[(y + dy) * w + x + dx] = 1
    }
  return { w, h, data }
}

/** Area the footprint covers, mm². */
export function footprintAreaMm2(fp: Footprint): number {
  let n = 0
  for (let i = 0; i < fp.data.length; i++) n += fp.data[i]
  return n * CELL_MM * CELL_MM
}

/** Each row's set cells as [start, end) pairs, plus the rows ordered widest first (fastest to reject). */
export interface Spans {
  rows: number[][]
  order: number[]
}

/** A footprint as row spans, for OccupancyGrid.clear. */
export function footprintSpans(fp: Footprint): Spans {
  const rows: number[][] = []
  const widths: number[] = []
  for (let y = 0; y < fp.h; y++) {
    const row: number[] = []
    let n = 0
    for (let x = 0; x < fp.w; x++) {
      if (!fp.data[y * fp.w + x]) continue
      const a = x
      while (x < fp.w && fp.data[y * fp.w + x]) x++
      row.push(a, x)
      n += x - a
    }
    rows.push(row)
    widths.push(n)
  }
  const order = rows
    .map((_, i) => i)
    .filter((i) => widths[i] > 0)
    .sort((a, b) => widths[b] - widths[a])
  return { rows, order }
}

/** One label's occupied cells, with per-row prefix counts so a span test is O(1). */
export class OccupancyGrid {
  private readonly occ: Uint8Array
  private readonly pre: Int32Array

  constructor(
    readonly w: number,
    readonly h: number
  ) {
    this.occ = new Uint8Array(w * h)
    this.pre = new Int32Array((w + 1) * h)
  }

  /** True when `spans`, its origin at cell (x, y), touches nothing placed. Cells off the grid count as free. */
  clear(spans: Spans, x: number, y: number): boolean {
    const { w, h, pre } = this
    for (const r of spans.order) {
      const row = y + r
      if (row < 0 || row >= h) continue
      const s = spans.rows[r]
      const base = row * (w + 1)
      for (let i = 0; i < s.length; i += 2) {
        const a = Math.max(0, x + s[i]),
          b = Math.min(w, x + s[i + 1])
        if (b > a && pre[base + b] - pre[base + a] > 0) return false
      }
    }
    return true
  }

  /** Marks a footprint with its origin at cell (x, y); cells off the grid are dropped. */
  mark(fp: Footprint, x: number, y: number): void {
    const { w, h, occ, pre } = this
    for (let r = 0; r < fp.h; r++) {
      const row = y + r
      if (row < 0 || row >= h) continue
      for (let c = 0; c < fp.w; c++) {
        const col = x + c
        if (col >= 0 && col < w && fp.data[r * fp.w + c]) occ[row * w + col] = 1
      }
      const base = row * (w + 1)
      for (let c = 0; c < w; c++) pre[base + c + 1] = pre[base + c] + occ[row * w + c]
    }
  }
}
