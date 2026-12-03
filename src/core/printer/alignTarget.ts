/**
 * The in-app alignment test: labels of 2, 4 and 6 in, each with three grey circles cut on their
 * printed edge. Every circle has mm scales crossing the cut at top, bottom, left and right
 * (ticks every 0.5 mm, −3 to +3, 0 on the printed edge, + and − marked), so the user reads where
 * the knife actually ran. Readings from all three lengths solve the full cut calibration.
 */
import type { Placed } from '../layout/pack'
import type { BuiltSticker } from '../sticker'
import type { Pt, Rgba } from '../types'
import { inToMm, MM_PER_IN } from '../units'
import { toCommanded, type CutCalibration } from './calibration'
import { CAL_OFFSET_MAX_MM, MAX_LENGTH_MM, PRINTABLE_WIDTH_MM } from './device'

export const ALIGN_LENGTHS_IN = [2, 4, 6] as const
export type AlignLengthIn = (typeof ALIGN_LENGTHS_IN)[number]
export type CircleId = 1 | 2 | 3

const DPI = 600
const PX_PER_MM = DPI / MM_PER_IN
/** Circle radius, scale reach either side of the edge, and room for the end signs. */
const R_MM = 9
const SCALE_MM = 3
const EXTENT_MM = R_MM + SCALE_MM + 2.5
/** Circle centers: 1 and 2 near the top corners, 3 centered 1 in above the label end. */
const TOP_Y_MM = 17
const SIDE_X_MM = 17
const FROM_END_MM = 25.4

export interface AlignCircle {
  id: CircleId
  cxMm: number
  cyMm: number
  rMm: number
}

/** One person's readings for one circle: where the cut crosses the top and left scales (mm). */
export interface AlignReading {
  lengthIn: number
  id: CircleId
  /** Top scale: + = the cut ran lower than the print (toward the label end). */
  topMm: number
  /** Left scale: + = the cut ran right of the print. */
  leftMm: number
}

// 5 × 7 glyphs for the label text, numbers and signs
const GLYPHS: Record<string, string[]> = {
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '6': ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  '+': ['00000', '00100', '00100', '11111', '00100', '00100', '00000'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000']
}

type Canvas = { img: Rgba; ox: number; oy: number } // ox/oy: page mm of the raster's top-left

function canvas(xMm: number, yMm: number, wMm: number, hMm: number): Canvas {
  const w = Math.round(wMm * PX_PER_MM),
    h = Math.round(hMm * PX_PER_MM)
  return { img: { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }, ox: xMm, oy: yMm }
}

/** Fills an axis-aligned rectangle given in page mm. */
function rect(
  c: Canvas,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  rgb: readonly number[]
): void {
  const { img } = c
  const px0 = Math.max(0, Math.round((Math.min(x0, x1) - c.ox) * PX_PER_MM)),
    px1 = Math.min(img.width, Math.round((Math.max(x0, x1) - c.ox) * PX_PER_MM))
  const py0 = Math.max(0, Math.round((Math.min(y0, y1) - c.oy) * PX_PER_MM)),
    py1 = Math.min(img.height, Math.round((Math.max(y0, y1) - c.oy) * PX_PER_MM))
  for (let y = py0; y < Math.max(py1, py0 + 1); y++)
    for (let x = px0; x < Math.max(px1, px0 + 1); x++)
      img.data.set([rgb[0], rgb[1], rgb[2], 255], (y * img.width + x) * 4)
}

/** Draws text with its top-left at page mm (x, y); `cellMm` is one glyph pixel. Returns its width in mm. */
function text(
  c: Canvas,
  x: number,
  y: number,
  s: string,
  cellMm: number,
  rgb: readonly number[] = [0, 0, 0]
): number {
  let cx = x
  for (const ch of s) {
    const g = GLYPHS[ch] ?? GLYPHS[' ']
    for (let r = 0; r < 7; r++)
      for (let k = 0; k < 5; k++)
        if (g[r][k] === '1')
          rect(c, cx + k * cellMm, y + r * cellMm, cx + (k + 1) * cellMm, y + (r + 1) * cellMm, rgb)
    cx += 6 * cellMm
  }
  return cx - x - cellMm
}
const textWidth = (s: string, cellMm: number): number => s.length * 6 * cellMm - cellMm

const NUMBER_CELL = 0.22 // glyphs ~1.1 × 1.5 mm
const SIGN_CELL = 0.36 // end signs ~1.8 mm
const LINE = 0.12 // tick and crosshair line width

/**
 * One scale crossing the circle edge. `dir` is the unit vector of increasing (+) readings, `edge` the
 * printed edge point, `side` the direction to put numbers on (perpendicular to `dir`).
 */
function scale(c: Canvas, edge: Pt, dir: Pt, side: Pt): void {
  const along = (t: number): Pt => ({ x: edge.x + dir.x * t, y: edge.y + dir.y * t })
  // spine
  const a = along(-SCALE_MM),
    b = along(SCALE_MM)
  rect(
    c,
    a.x - (dir.y ? LINE / 2 : 0),
    a.y - (dir.x ? LINE / 2 : 0),
    b.x + (dir.y ? LINE / 2 : 0),
    b.y + (dir.x ? LINE / 2 : 0),
    [0, 0, 0]
  )
  for (let k = -SCALE_MM * 2; k <= SCALE_MM * 2; k++) {
    const t = k / 2
    const len = k === 0 ? 2.4 : k % 2 === 0 ? 1.4 : 0.8
    const p = along(t)
    // ticks run perpendicular to `dir`, centered on the spine (0 mark is longer, on both sides)
    const half = len / 2
    if (dir.x === 0) rect(c, p.x - half, p.y - LINE / 2, p.x + half, p.y + LINE / 2, [0, 0, 0])
    else rect(c, p.x - LINE / 2, p.y - half, p.x + LINE / 2, p.y + half, [0, 0, 0])
    if (k !== 0 && k % 2 === 0) {
      const n = k / 2
      const label = `${n > 0 ? '+' : '-'}${Math.abs(n)}`
      // alternate sides so numbers 1 mm apart never touch
      const s = Math.abs(n) % 2 === 1 ? 1 : -1
      const w = textWidth(label, NUMBER_CELL),
        h = 7 * NUMBER_CELL
      const off = 1.0
      const cx = p.x + side.x * s * (off + w / 2),
        cy = p.y + side.y * s * (off + h / 2)
      text(c, cx - w / 2, cy - h / 2, label, NUMBER_CELL)
    }
  }
  // big + and − beyond the ends
  for (const [t, sign] of [
    [SCALE_MM + 1.3, '+'],
    [-(SCALE_MM + 1.3), '-']
  ] as const) {
    const p = along(t)
    const w = textWidth(sign, SIGN_CELL),
      h = 7 * SIGN_CELL
    text(c, p.x - w / 2, p.y - h / 2, sign, SIGN_CELL)
  }
}

function circleSticker(circle: AlignCircle): {
  built: BuiltSticker
  placed: Omit<Placed, 'instanceId' | 'stickerId'>
} {
  const { cxMm: cx, cyMm: cy, rMm: r } = circle
  const size = 2 * EXTENT_MM
  const c = canvas(cx - EXTENT_MM, cy - EXTENT_MM, size, size)
  const { img } = c
  // grey disc
  for (let y = 0; y < img.height; y++)
    for (let x = 0; x < img.width; x++) {
      const mx = c.ox + (x + 0.5) / PX_PER_MM,
        my = c.oy + (y + 0.5) / PX_PER_MM
      if (Math.hypot(mx - cx, my - cy) <= r)
        img.data.set([158, 158, 158, 255], (y * img.width + x) * 4)
    }
  // crosshairs
  rect(c, cx - r, cy - LINE / 2, cx + r, cy + LINE / 2, [0, 0, 0])
  rect(c, cx - LINE / 2, cy - r, cx + LINE / 2, cy + r, [0, 0, 0])
  // scales: + is down on the top/bottom scales and right on the left/right scales (screen terms)
  scale(c, { x: cx, y: cy - r }, { x: 0, y: 1 }, { x: 1, y: 0 })
  scale(c, { x: cx, y: cy + r }, { x: 0, y: 1 }, { x: 1, y: 0 })
  scale(c, { x: cx - r, y: cy }, { x: 1, y: 0 }, { x: 0, y: 1 })
  scale(c, { x: cx + r, y: cy }, { x: 1, y: 0 }, { x: 0, y: 1 })
  // the circle's number, large, in its lower-left quarter
  const num = String(circle.id),
    cell = 0.55
  text(c, cx - r * 0.55 - textWidth(num, cell) / 2, cy + r * 0.3, num, cell)
  const segments = 144
  const cut = Array.from({ length: segments }, (_, i) => {
    const t = (i / segments) * 2 * Math.PI
    return { x: EXTENT_MM + r * Math.cos(t), y: EXTENT_MM + r * Math.sin(t) }
  })
  return {
    built: {
      widthMm: size,
      heightMm: size,
      raster: img,
      cutPaths: [cut],
      removedSpecks: 0,
      droppedPieces: 0,
      sourceDpi: DPI,
      warnings: []
    },
    placed: {
      label: 0,
      xMm: cx - EXTENT_MM,
      yMm: cy - EXTENT_MM,
      rotation: 0,
      wMm: size,
      hMm: size
    }
  }
}

/** The circles on a label `lengthIn` inches long. */
export function alignCircles(lengthIn: number): AlignCircle[] {
  const L = inToMm(lengthIn)
  return [
    { id: 1, cxMm: SIDE_X_MM, cyMm: TOP_Y_MM, rMm: R_MM },
    { id: 2, cxMm: PRINTABLE_WIDTH_MM - SIDE_X_MM, cyMm: TOP_Y_MM, rMm: R_MM },
    {
      id: 3,
      cxMm: PRINTABLE_WIDTH_MM / 2,
      cyMm: Math.round((L - FROM_END_MM) * 1000) / 1000,
      rMm: R_MM
    }
  ]
}

/** One alignment test label: three scaled circles plus the label's length printed at the top. */
export function alignmentLabel(lengthIn: AlignLengthIn): {
  label: { lengthMm: number; placed: Placed[] }
  stickers: Map<string, BuiltSticker>
  circles: AlignCircle[]
} {
  const lengthMm = inToMm(lengthIn)
  const circles = alignCircles(lengthIn)
  const stickers = new Map<string, BuiltSticker>()
  const placed: Placed[] = []
  for (const circle of circles) {
    const { built, placed: p } = circleSticker(circle)
    const id = `align-${lengthIn}-${circle.id}`
    stickers.set(id, built)
    placed.push({ ...p, instanceId: id, stickerId: id })
  }
  // "2 IN" etc. between circles 1 and 2 (printed only: no cut)
  const caption = `${lengthIn} IN`,
    cell = 0.4
  const w = textWidth(caption, cell) + 1,
    h = 7 * cell + 1
  const cap = canvas(PRINTABLE_WIDTH_MM / 2 - w / 2, 4, w, h)
  text(cap, cap.ox + 0.5, cap.oy + 0.5, caption, cell)
  stickers.set(`align-${lengthIn}-caption`, {
    widthMm: cap.img.width / PX_PER_MM,
    heightMm: cap.img.height / PX_PER_MM,
    raster: cap.img,
    cutPaths: [],
    removedSpecks: 0,
    droppedPieces: 0,
    sourceDpi: DPI,
    warnings: []
  })
  placed.push({
    instanceId: `align-${lengthIn}-caption`,
    stickerId: `align-${lengthIn}-caption`,
    label: 0,
    xMm: cap.ox,
    yMm: cap.oy,
    rotation: 0,
    wMm: cap.img.width / PX_PER_MM,
    hMm: cap.img.height / PX_PER_MM
  })
  return { label: { lengthMm, placed }, stickers, circles }
}

/** Least squares y = a·x + b. */
function line(pts: { x: number; y: number }[]): { a: number; b: number } {
  const n = pts.length
  const mx = pts.reduce((s, p) => s + p.x, 0) / n,
    my = pts.reduce((s, p) => s + p.y, 0) / n
  const sxx = pts.reduce((s, p) => s + (p.x - mx) ** 2, 0)
  if (sxx < 1e-9) return { a: 0, b: my }
  const a = pts.reduce((s, p) => s + (p.x - mx) * (p.y - my), 0) / sxx
  return { a, b: my - a * mx }
}

const round = (v: number, step: number): number => Math.round(v / step) * step + 0

/**
 * The calibration that makes the cuts land where the readings say they should, given the readings
 * were taken on labels cut with `current`. Fits the whole model: X offset and stretch, Y stretch,
 * and where the Y stretch pivots (from the three label lengths).
 */
export function solveAlignment(current: CutCalibration, readings: AlignReading[]): CutCalibration {
  const xs: { x: number; y: number }[] = []
  const ys: { x: number; y: number }[] = []
  for (const r of readings) {
    const circle = alignCircles(r.lengthIn).find((c) => c.id === r.id)
    if (!circle) continue
    const L = inToMm(r.lengthIn)
    const top = { x: circle.cxMm, y: circle.cyMm - circle.rMm }
    const left = { x: circle.cxMm - circle.rMm, y: circle.cyMm }
    const cy = toCommanded(top, current, L).y
    const cx = toCommanded(left, current, L).x
    // physical − commanded is linear in the unknowns (see calibration.ts)
    xs.push({ x: cx, y: left.x + r.leftMm - cx }) // = (scaleX − 1)·cmd + offsetX
    ys.push({ x: cy - L, y: top.y + r.topMm - cy }) // = (scaleY − 1)·(cmd − L) + [offsetY + (scaleY − 1)·anchor]
  }
  if (readings.length === 0) return current
  const fx = line(xs)
  const fy = line(ys)
  const scaleY = 1 + fy.a
  let anchor = current.anchorYmm
  let offsetY = fy.b - fy.a * anchor
  // prefer explaining the Y error by the pivot alone when the stretch is measurable
  if (Math.abs(fy.a) > 1e-4) {
    const a = fy.b / fy.a
    if (a >= 0 && a <= MAX_LENGTH_MM) {
      anchor = a
      offsetY = 0
    }
  }
  offsetY = Math.max(-CAL_OFFSET_MAX_MM, Math.min(CAL_OFFSET_MAX_MM, offsetY))
  return {
    offsetXmm: round(fx.b, 0.01),
    scaleX: round(1 + fx.a, 0.00001),
    offsetYmm: round(offsetY, 0.01),
    scaleY: round(scaleY, 0.00001),
    anchorYmm: round(anchor, 0.1)
  }
}
