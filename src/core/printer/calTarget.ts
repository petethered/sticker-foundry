import type { Placed } from '../layout/pack'
import type { BuiltSticker } from '../sticker'
import type { Rgba } from '../types'

export type SquareId = 'A' | 'B' | 'C'
export interface TargetSquare {
  id: SquareId
  color: string
  xMm: number
  yMm: number
  sizeMm: 12.7
}

const SIZE_MM = 12.7
const DPI = 600
const PX = Math.round((SIZE_MM / 25.4) * DPI)
/** Space under each square for its letter. */
const LETTER_MM = 6.35
/** The registration test verified on the printer (jobs 228-237): 1/2 in squares on a 4 in label. */
const SQUARES: {
  id: SquareId
  color: string
  rgb: [number, number, number]
  xMm: number
  yMm: number
}[] = [
  { id: 'A', color: 'red', rgb: [255, 0, 0], xMm: 12.7, yMm: 12.7 },
  { id: 'B', color: 'blue', rgb: [0, 0, 255], xMm: 82.55, yMm: 12.7 },
  { id: 'C', color: 'green', rgb: [0, 153, 0], xMm: 47.625, yMm: 76.2 }
]

/** 5 × 7 glyphs for the square letters. */
const GLYPHS: Record<SquareId, string[]> = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01110', '10001', '10000', '10000', '10000', '10001', '01110']
}

function squareRaster(id: SquareId, rgb: [number, number, number]): Rgba {
  const w = PX,
    h = PX + Math.round((LETTER_MM / 25.4) * DPI)
  const data = new Uint8ClampedArray(w * h * 4)
  const put = (x: number, y: number, c: readonly number[]): void =>
    data.set([c[0], c[1], c[2], 255], (y * w + x) * 4)
  const line = Math.max(2, Math.round(DPI / 144)) // ~0.5 pt white crosshairs
  for (let y = 0; y < PX; y++)
    for (let x = 0; x < PX; x++) {
      const cross = Math.abs(x - PX / 2) < line / 2 || Math.abs(y - PX / 2) < line / 2
      put(x, y, cross ? [255, 255, 255] : rgb)
    }
  const cell = 14,
    glyph = GLYPHS[id]
  const gx = Math.round((w - 5 * cell) / 2),
    gy = PX + Math.round((h - PX - 7 * cell) / 2)
  for (let r = 0; r < 7; r++)
    for (let c = 0; c < 5; c++)
      if (glyph[r][c] === '1')
        for (let y = 0; y < cell; y++)
          for (let x = 0; x < cell; x++) put(gx + c * cell + x, gy + r * cell + y, [0, 0, 0])
  return { width: w, height: h, data }
}

/** Default target length (4 in), the length the wizard uses. */
export const TARGET_LENGTH_MM = 101.6

/** Squares for a label `lengthMm` long: A and B near the top corners, C 25.4 mm above the end. */
function squaresFor(lengthMm: number): typeof SQUARES {
  return SQUARES.map((s) =>
    s.id === 'C' ? { ...s, yMm: Math.round((lengthMm - 25.4) * 1000) / 1000 } : s
  )
}

/**
 * The calibration target: one label (4 in by default) with squares A, B and C, cut exactly on
 * each square's edge. Other lengths are for checking how registration changes with label length.
 */
export function calibrationTarget(lengthMm = TARGET_LENGTH_MM): {
  label: { lengthMm: number; placed: Placed[] }
  stickers: Map<string, BuiltSticker>
  squares: TargetSquare[]
} {
  const stickers = new Map<string, BuiltSticker>()
  const placed: Placed[] = []
  const squares = squaresFor(lengthMm)
  for (const s of squares) {
    const raster = squareRaster(s.id, s.rgb)
    const id = `cal-${s.id}`
    stickers.set(id, {
      widthMm: SIZE_MM,
      heightMm: SIZE_MM + LETTER_MM,
      raster,
      cutPaths: [
        [
          { x: 0, y: 0 },
          { x: SIZE_MM, y: 0 },
          { x: SIZE_MM, y: SIZE_MM },
          { x: 0, y: SIZE_MM }
        ]
      ],
      removedSpecks: 0,
      droppedPieces: 0,
      sourceDpi: DPI,
      warnings: []
    })
    placed.push({
      instanceId: id,
      stickerId: id,
      label: 0,
      xMm: s.xMm,
      yMm: s.yMm,
      rotation: 0,
      wMm: SIZE_MM,
      hMm: SIZE_MM + LETTER_MM
    })
  }
  return {
    label: { lengthMm, placed },
    stickers,
    squares: squares.map(({ id, color, xMm, yMm }) => ({ id, color, xMm, yMm, sizeMm: SIZE_MM }))
  }
}

/** Ring width and count on each side of the cut line. */
const RING_MM = 0.5
const RINGS = 4

/**
 * Colors of the 0.5 mm rings, counted from the intended cut line outward (outside) and inward
 * (inside). After peeling, the colors left around each edge show where the knife landed.
 */
export const RING_COLORS = {
  outside: [
    { name: 'yellow', rgb: [255, 230, 0] },
    { name: 'cyan', rgb: [0, 180, 230] },
    { name: 'magenta', rgb: [220, 0, 140] },
    { name: 'black', rgb: [0, 0, 0] }
  ],
  inside: [
    { name: 'red', rgb: [230, 30, 30] },
    { name: 'green', rgb: [0, 160, 60] },
    { name: 'blue', rgb: [30, 60, 220] },
    { name: 'grey', rgb: [140, 140, 140] }
  ]
} as const

function ringRaster(id: SquareId): { raster: Rgba; marginMm: number } {
  const marginMm = RING_MM * RINGS
  const sizeMm = SIZE_MM + 2 * marginMm
  const n = Math.round((sizeMm / 25.4) * DPI)
  const data = new Uint8ClampedArray(n * n * 4)
  const half = SIZE_MM / 2,
    c = sizeMm / 2
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const mx = ((x + 0.5) / n) * sizeMm,
        my = ((y + 0.5) / n) * sizeMm
      const d = Math.max(Math.abs(mx - c), Math.abs(my - c)) - half // signed distance to the cut square (max-norm)
      const k = Math.floor(Math.abs(d) / RING_MM)
      const rgb =
        d >= 0
          ? RING_COLORS.outside[Math.min(k, RINGS - 1)].rgb
          : k < RINGS
            ? RING_COLORS.inside[k].rgb
            : [255, 255, 255]
      data.set([rgb[0], rgb[1], rgb[2], 255], (y * n + x) * 4)
    }
  // the square's letter in the white middle
  const cell = 10,
    glyph = GLYPHS[id]
  const gx = Math.round((n - 5 * cell) / 2),
    gy = Math.round((n - 7 * cell) / 2)
  for (let r = 0; r < 7; r++)
    for (let col = 0; col < 5; col++)
      if (glyph[r][col] === '1')
        for (let y = 0; y < cell; y++)
          for (let x = 0; x < cell; x++)
            data.set([0, 0, 0, 255], ((gy + r * cell + y) * n + gx + col * cell + x) * 4)
  return { raster: { width: n, height: n, data }, marginMm }
}

/**
 * Registration target with measuring rings: the same A/B/C squares and cuts as calibrationTarget,
 * each surrounded by 0.5 mm color rings inside and outside the cut line (see RING_COLORS).
 */
export function ringTarget(lengthMm = TARGET_LENGTH_MM): {
  label: { lengthMm: number; placed: Placed[] }
  stickers: Map<string, BuiltSticker>
  squares: TargetSquare[]
} {
  const stickers = new Map<string, BuiltSticker>()
  const placed: Placed[] = []
  const squares = squaresFor(lengthMm)
  for (const s of squares) {
    const { raster, marginMm } = ringRaster(s.id)
    const size = SIZE_MM + 2 * marginMm
    const id = `ring-${s.id}`
    stickers.set(id, {
      widthMm: size,
      heightMm: size,
      raster,
      cutPaths: [
        [
          { x: marginMm, y: marginMm },
          { x: marginMm + SIZE_MM, y: marginMm },
          { x: marginMm + SIZE_MM, y: marginMm + SIZE_MM },
          { x: marginMm, y: marginMm + SIZE_MM }
        ]
      ],
      removedSpecks: 0,
      droppedPieces: 0,
      sourceDpi: DPI,
      warnings: []
    })
    placed.push({
      instanceId: id,
      stickerId: id,
      label: 0,
      xMm: s.xMm - marginMm,
      yMm: s.yMm - marginMm,
      rotation: 0,
      wMm: size,
      hMm: size
    })
  }
  return {
    label: { lengthMm, placed },
    stickers,
    squares: squares.map(({ id, color, xMm, yMm }) => ({ id, color, xMm, yMm, sizeMm: SIZE_MM }))
  }
}
