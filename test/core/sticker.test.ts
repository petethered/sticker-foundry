import { expect, test } from 'vitest'
import { signedArea } from '../../src/core/geometry/contour'
import {
  buildStickers,
  DEFAULT_SETTINGS,
  prepareArt,
  StickerError,
  type BuiltSticker
} from '../../src/core/sticker'
import type { Path } from '../../src/core/types'
import { blank, disc, mockup, noise, onWhite, setPx, withSpecks } from '../fixtures'

const bbox = (paths: Path[]) => {
  const pts = paths.flat()
  const xs = pts.map((p) => p.x),
    ys = pts.map((p) => p.y)
  return {
    minX: Math.min(...xs),
    maxX: Math.max(...xs),
    minY: Math.min(...ys),
    maxY: Math.max(...ys)
  }
}
const cutWidth = (s: BuiltSticker): number => {
  const b = bbox(s.cutPaths)
  return b.maxX - b.minX
}

test('a specked disc becomes one sticker with the rim added to the cut', () => {
  const src = withSpecks(disc(600, 600, 300, 300, 250), 20, 5)
  const out = buildStickers(src, { ...DEFAULT_SETTINGS, heightMm: 25.4 })
  expect(out).toHaveLength(1)
  expect(out[0].removedSpecks).toBeGreaterThan(0)
  expect(Math.abs(cutWidth(out[0]) - 24.17)).toBeLessThanOrEqual(0.3)
  // cut lies inside the raster, which includes the bleed
  const b = bbox(out[0].cutPaths)
  expect(b.minX).toBeGreaterThan(0)
  expect(b.maxX).toBeLessThan(out[0].widthMm)
  expect(out[0].raster.width).toBe(Math.round(out[0].widthMm * (600 / 25.4)))
})

test('separate pieces give one sticker per component; join merges close parts', () => {
  // two discs r=100 px, 1 mm (≈24 px) apart at 600 px = 25.4 mm
  const img = disc(600, 300, 150, 150, 100)
  disc(600, 300, 150 + 200 + 24, 150, 100, [10, 200, 10], img)
  expect(
    buildStickers(img, { ...DEFAULT_SETTINGS, heightMm: 12.7, pieces: 'separate' })
  ).toHaveLength(2)
  const joined = buildStickers(img, {
    ...DEFAULT_SETTINGS,
    heightMm: 12.7,
    pieces: 'join',
    rimMm: 1.5
  })
  expect(joined).toHaveLength(1)
  expect(joined[0].cutPaths).toHaveLength(1)
})

test('an opaque white-background image has its background removed (Review Focus 1)', () => {
  const out = buildStickers(onWhite(disc(400, 400, 200, 200, 100)), {
    ...DEFAULT_SETTINGS,
    heightMm: 25.4
  })
  expect(out).toHaveLength(1)
  expect(out[0].warnings).not.toContain('no-background-found')
  // disc diameter 200/400 of 25.4 mm + 2 × 1.5 mm rim
  expect(Math.abs(cutWidth(out[0]) - 15.7)).toBeLessThanOrEqual(0.3)
})

test('a fully transparent image is a sticker error, not a crash (Review Focus 1)', () => {
  try {
    buildStickers(blank(100, 100), DEFAULT_SETTINGS)
    expect.unreachable()
  } catch (e) {
    expect(e).toBeInstanceOf(StickerError)
    expect((e as StickerError).code).toBe('empty')
    expect((e as Error).message).toMatch(/^Nothing to cut: the image is empty after cleanup/)
  }
})

test('an opaque image with no flat background gets a rectangular cut (Review Focus 1)', () => {
  const out = buildStickers(noise(300, 200), { ...DEFAULT_SETTINGS, heightMm: 25.4 })
  expect(out).toHaveLength(1)
  expect(out[0].warnings).toContain('no-background-found')
  expect(out[0].cutPaths).toHaveLength(1)
  const p = out[0].cutPaths[0]
  const b = bbox([p])
  // a rectangle whose corners are rounded only by the rim
  expect(Math.abs(signedArea(p)) / ((b.maxX - b.minX) * (b.maxY - b.minY))).toBeGreaterThan(0.97)
  expect(p.length).toBeLessThanOrEqual(64)
})

test('huge sources are downscaled to 600 dpi before mask work (Review Focus 3)', () => {
  const src = disc(8000, 8000, 4000, 4000, 3900)
  const [s] = buildStickers(src, { ...DEFAULT_SETTINGS, heightMm: 50 })
  expect(s.raster.width).toBeLessThanOrEqual(Math.ceil(((50 + 2 * (1.5 + 0.75)) / 25.4) * 600) + 2)
  expect(Math.abs(s.sourceDpi - 4064)).toBeLessThan(1)
  expect(s.warnings).not.toContain('low-res')
})

test('low-res warning uses the source resolution', () => {
  const [s] = buildStickers(disc(200, 200, 100, 100, 90), { ...DEFAULT_SETTINGS, heightMm: 50 })
  expect(s.warnings).toContain('low-res')
  expect(Math.round(s.sourceDpi)).toBe(102)
})

test('shape presets replace the traced outline', () => {
  const src = disc(400, 400, 200, 200, 120)
  for (const shape of ['circle', 'roundrect', 'square'] as const) {
    const [s] = buildStickers(src, { ...DEFAULT_SETTINGS, heightMm: 25.4, shape })
    expect(s.cutPaths).toHaveLength(1)
    const b = bbox(s.cutPaths)
    expect(b.minX).toBeGreaterThan(0)
    expect(b.maxX).toBeLessThan(s.widthMm)
  }
})

test('joined pieces fill the gap between them with the rim fill, not black', () => {
  const img = disc(600, 300, 150, 150, 100)
  disc(600, 300, 150 + 200 + 24, 150, 100, [10, 200, 10], img)
  const [s] = buildStickers(img, {
    ...DEFAULT_SETTINGS,
    heightMm: 12.7,
    pieces: 'join',
    rimMm: 1.5,
    haloPx: 0
  })
  // the gap midpoint sits at the raster's vertical center, x = (gap center − left art edge) + left padding
  const r = s.raster
  const y = Math.floor(r.height / 2)
  const row = Array.from({ length: r.width }, (_, x) => [
    r.data[(y * r.width + x) * 4],
    r.data[(y * r.width + x) * 4 + 1],
    r.data[(y * r.width + x) * 4 + 2]
  ])
  const dark = row.filter(([a, b, c]) => a + b + c < 60)
  expect(dark).toHaveLength(0)
})

// Sample sticker mockups (AI-generated) — art in a white die-cut border with a drop shadow on a flat background.
// The app removes background, shadow and the old border, then adds its own rim.
const artCutWidth = (artR: number, size: number, heightMm: number, rimMm: number): number =>
  ((2 * artR) / size) * heightMm + 2 * rimMm

test('a sticker mockup on white loses its shadow and old white border', () => {
  // the white border is close enough to the background that background removal takes it
  const [s] = buildStickers(mockup(), { ...DEFAULT_SETTINGS, heightMm: 50.8 })
  expect(Math.abs(cutWidth(s) - artCutWidth(140, 400, 50.8, 1.5))).toBeLessThanOrEqual(0.5)
})

test('a sticker mockup on a purple background loses its shadow and old white border', () => {
  const [s] = buildStickers(mockup({ bg: [118, 108, 168], art: [90, 60, 150] }), {
    ...DEFAULT_SETTINGS,
    heightMm: 50.8
  })
  expect(s.warnings).toContain('border-removed')
  expect(Math.abs(cutWidth(s) - artCutWidth(140, 400, 50.8, 1.5))).toBeLessThanOrEqual(0.5)
})

test('a transparent PNG sticker with a white border is peeled too', () => {
  const img = mockup({ shadow: false })
  // make the background transparent
  for (let i = 0; i < img.data.length; i += 4)
    if (img.data[i] > 240 && Math.hypot(((i / 4) % 400) - 200, Math.floor(i / 4 / 400) - 200) > 160)
      img.data[i + 3] = 0
  const [s] = buildStickers(img, { ...DEFAULT_SETTINGS, heightMm: 50.8 })
  expect(s.warnings).toContain('border-removed')
  expect(Math.abs(cutWidth(s) - artCutWidth(140, 400, 50.8, 1.5))).toBeLessThanOrEqual(0.5)
})

test('peel off keeps the old border inside the cut', () => {
  const [s] = buildStickers(mockup({ bg: [118, 108, 168], art: [90, 60, 150] }), {
    ...DEFAULT_SETTINGS,
    heightMm: 50.8,
    peel: 'off'
  })
  expect(s.warnings).not.toContain('border-removed')
  expect(Math.abs(cutWidth(s) - artCutWidth(154, 400, 50.8, 1.5))).toBeLessThanOrEqual(0.5)
})

test('art without a white border is not peeled', () => {
  const [s] = buildStickers(onWhite(disc(400, 400, 200, 200, 140)), {
    ...DEFAULT_SETTINGS,
    heightMm: 50.8
  })
  expect(s.warnings).not.toContain('border-removed')
})

test('rounded corners never pull the cut off the printed area (inside corner of an L)', () => {
  const img = blank(300, 200)
  for (let y = 0; y < 200; y++)
    for (let x = 0; x < 300; x++)
      if (x < 80 || y > 140) img.data.set([200, 40, 40, 255], (y * 300 + x) * 4)
  const [s] = buildStickers(img, { ...DEFAULT_SETTINGS, heightMm: 20, corners: 'rounded' })
  const ppm = s.raster.width / s.widthMm
  const path = s.cutPaths[0]
  let offPaint = 0
  for (let i = 0; i < path.length; i++) {
    const a = path[i],
      b = path[(i + 1) % path.length]
    for (let t = 0; t <= 1; t += 0.05) {
      const x = Math.floor((a.x + (b.x - a.x) * t) * ppm),
        y = Math.floor((a.y + (b.y - a.y) * t) * ppm)
      if (s.raster.data[(y * s.raster.width + x) * 4 + 3] === 0) offPaint++
    }
  }
  expect(offPaint).toBe(0)
})

test('white art (lettering) is not mistaken for an old border', () => {
  const img = blank(600, 200)
  for (const x0 of [60, 160, 260, 360, 460])
    for (let y = 30; y < 170; y++)
      for (let x = x0; x < x0 + 30; x++) img.data.set([255, 255, 255, 255], (y * 600 + x) * 4)
  const out = buildStickers(img, { ...DEFAULT_SETTINGS, heightMm: 20 })
  expect(out[0].warnings).not.toContain('border-removed')
  // bars span x 60..490 of 600 px; at 20 mm per 200 px that is 43 mm, plus the 1.5 mm rim each side
  const widths = out.map(cutWidth)
  expect(Math.max(...widths)).toBeGreaterThan(40)
})

test('a pale disc with no darker art inside is not peeled', () => {
  const img = disc(300, 300, 150, 150, 120, [235, 235, 240])
  const [s] = buildStickers(img, { ...DEFAULT_SETTINGS, heightMm: 25.4 })
  expect(s.warnings).not.toContain('border-removed')
  expect(Math.abs(cutWidth(s) - ((240 / 300) * 25.4 + 3))).toBeLessThan(0.4)
})

test('a grey outline touching a white background is kept (not treated as shadow)', () => {
  // dark disc r=100 with a 6 px 160-grey outline, on white, opaque
  const img = blank(300, 300)
  for (let y = 0; y < 300; y++)
    for (let x = 0; x < 300; x++) {
      const d = Math.hypot(x + 0.5 - 150, y + 0.5 - 150)
      img.data.set(
        d <= 100 ? [30, 30, 30, 255] : d <= 106 ? [160, 160, 160, 255] : [246, 246, 246, 255],
        (y * 300 + x) * 4
      )
    }
  const [s] = buildStickers(img, { ...DEFAULT_SETTINGS, heightMm: 25.4 })
  expect(Math.abs(cutWidth(s) - ((212 / 300) * 25.4 + 3))).toBeLessThan(0.4)
})

test('a disc close to its image edge gets a round cut (no bumps toward the edges)', () => {
  const [s] = buildStickers(disc(300, 300, 150, 150, 140), { ...DEFAULT_SETTINGS, heightMm: 25.4 })
  const p = s.cutPaths[0]
  const cx = p.reduce((a, q) => a + q.x, 0) / p.length,
    cy = p.reduce((a, q) => a + q.y, 0) / p.length
  const r = p.map((q) => Math.hypot(q.x - cx, q.y - cy))
  expect(Math.max(...r) - Math.min(...r)).toBeLessThan(0.15)
})

/** A red tail on white with a white band across it (white-on-white art, no outline): 600 px = 25.4 mm. */
function bandedTail(): ReturnType<typeof blank> {
  const img = onWhite(disc(600, 400, 150, 200, 110))
  // the tail: a bar to the right, interrupted by a 1 mm (24 px) white band at x 400..424
  for (let y = 180; y < 220; y++)
    for (let x = 250; x < 560; x++)
      setPx(img, x, y, x >= 400 && x < 424 ? [255, 255, 255] : [200, 30, 30])
  return img
}

test('white art inside the outline survives background removal (a white band across a tail)', () => {
  const { img, mask } = prepareArt(bandedTail(), { ...DEFAULT_SETTINGS, heightMm: 16.9 })
  const i = 200 * img.width + 412
  expect(mask.data[i]).toBe(1)
  expect(img.data[i * 4 + 3]).toBe(255)
  expect(img.data[i * 4]).toBeGreaterThan(240) // printed as the art's own white, not the rim color
  // open background stays removed: far from the art, and right beside the bar (art on one side only)
  expect(mask.data[20 * img.width + 20]).toBe(0)
  expect(mask.data[170 * img.width + 320]).toBe(0)
})

test('white between two separately cut pieces stays background', () => {
  // two red squares on white, 1 mm (24 px) apart: in separate mode they must stay two stickers
  const img = onWhite(blank(600, 300))
  for (let y = 100; y < 200; y++)
    for (let x = 100; x < 500; x++) if (x < 288 || x >= 312) setPx(img, x, y, [200, 30, 30])
  expect(
    buildStickers(img, { ...DEFAULT_SETTINGS, heightMm: 12.7, pieces: 'separate' })
  ).toHaveLength(2)
})

/** A big disc and a tiny dot 6 mm away (600 px = 25.4 mm). */
const discAndDot = (): ReturnType<typeof blank> =>
  disc(600, 300, 500, 150, 14, [10, 10, 200], disc(600, 300, 150, 150, 120))

test('tiny pieces beyond the rim are left out when Drop tiny pieces is on, and counted', () => {
  const s = { ...DEFAULT_SETTINGS, heightMm: 12.7 }
  const [joined] = buildStickers(discAndDot(), { ...s, dropTinyPieces: true })
  expect(joined.cutPaths).toHaveLength(1)
  expect(joined.droppedPieces).toBe(1)
  expect(
    buildStickers(discAndDot(), { ...s, dropTinyPieces: true, pieces: 'separate' })
  ).toHaveLength(1)
})

test('tiny pieces are kept as their own cuts when Drop tiny pieces is off', () => {
  const s = { ...DEFAULT_SETTINGS, heightMm: 12.7, dropTinyPieces: false }
  expect(buildStickers(discAndDot(), s)[0].cutPaths).toHaveLength(2)
  expect(buildStickers(discAndDot(), { ...s, pieces: 'separate' })).toHaveLength(2)
})
