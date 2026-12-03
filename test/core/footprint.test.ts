import { expect, test } from 'vitest'
import {
  dilateFootprint,
  footprintFromRaster,
  footprintSpans,
  OccupancyGrid,
  rotateFootprint
} from '../../src/core/layout/footprint'
import { DEFAULT_PAGE, fillCount, packLabels, type PackItem } from '../../src/core/layout/pack'
import type { Rgba } from '../../src/core/types'

const PX_PER_MM = 10

/** A raster w × h mm whose printed (opaque) area is where `inside(xMm, yMm)` holds. */
function shapeRaster(wMm: number, hMm: number, inside: (x: number, y: number) => boolean): Rgba {
  const width = Math.round(wMm * PX_PER_MM),
    height = Math.round(hMm * PX_PER_MM)
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (inside((x + 0.5) / PX_PER_MM, (y + 0.5) / PX_PER_MM)) data[(y * width + x) * 4 + 3] = 255
  return { width, height, data }
}

const cell = (fp: { w: number; data: Uint8Array }, x: number, y: number): number =>
  fp.data[y * fp.w + x]

test('a footprint sets every cell the printed area touches, and no others', () => {
  // printed area: the left 1.2 mm of a 3 × 2 mm raster
  const fp = footprintFromRaster(
    shapeRaster(3, 2, (x) => x < 1.2),
    3,
    2
  )
  expect([fp.w, fp.h]).toEqual([6, 4])
  for (let y = 0; y < 4; y++)
    expect([0, 1, 2, 3, 4, 5].map((x) => cell(fp, x, y))).toEqual([1, 1, 1, 0, 0, 0])
})

test('a hole inside the printed area counts as printed (the knife cuts only the outside)', () => {
  const ring = footprintFromRaster(
    shapeRaster(10, 10, (x, y) => Math.max(Math.abs(x - 5), Math.abs(y - 5)) > 3),
    10,
    10
  )
  expect(ring.data.every((v) => v === 1)).toBe(true)
})

test('turning a footprint follows the layout turn (x, y) → (h − y, x)', () => {
  // a single printed cell at the top-left of a 2 × 1 mm sticker ends up top-right once turned
  const fp = footprintFromRaster(
    shapeRaster(2, 1, (x, y) => x < 0.5 && y < 0.5),
    2,
    1
  )
  const r = rotateFootprint(fp, 1)
  expect([r.w, r.h]).toEqual([2, 4])
  expect(r.data.reduce((s, v) => s + v, 0)).toBe(1)
  expect(cell(r, 1, 0)).toBe(1)
})

test('a turn that lands between cells covers both', () => {
  // 1.2 mm tall: the turned footprint is offset by 0.3 of a cell
  const fp = footprintFromRaster(
    shapeRaster(1, 1.2, (_, y) => y < 0.5),
    1,
    1.2
  )
  const r = rotateFootprint(fp, 1.2)
  // printed band x ∈ [0.7, 1.2] mm after turning → cells 1 and 2
  expect([0, 1, 2].map((x) => cell(r, x, 0))).toEqual([0, 1, 1])
})

test('dilation grows a footprint by g cells on every side', () => {
  const d = dilateFootprint({ w: 1, h: 1, data: new Uint8Array([1]) }, 2)
  expect([d.w, d.h]).toEqual([5, 5])
  expect(d.data.every((v) => v === 1)).toBe(true)
})

test('the occupancy grid reports a collision only where cells meet', () => {
  const g = new OccupancyGrid(10, 10)
  g.mark({ w: 2, h: 2, data: new Uint8Array([1, 1, 1, 1]) }, 4, 4)
  const dot = footprintSpans({ w: 1, h: 1, data: new Uint8Array([1]) })
  expect(g.clear(dot, 5, 5)).toBe(false)
  expect(g.clear(dot, 6, 5)).toBe(true)
  expect(g.clear(dot, -3, 5)).toBe(true)
})

// A 90 × 40 mm U whose 30 × 25 mm hollow opens at the top, and a 20 mm square.
const U = { w: 90, h: 40, inside: (x: number, y: number): boolean => !(x > 30 && x < 60 && y < 25) }
const uItem = (id: string): PackItem => ({
  instanceId: id,
  stickerId: 'u',
  wMm: U.w,
  hMm: U.h,
  shape: footprintFromRaster(shapeRaster(U.w, U.h, U.inside), U.w, U.h)
})
const square = (id: string): PackItem => ({
  instanceId: id,
  stickerId: 'sq',
  wMm: 20,
  hMm: 20,
  shape: footprintFromRaster(
    shapeRaster(20, 20, () => true),
    20,
    20
  )
})

test('a sticker nests in another sticker’s hollow, shortening the label', () => {
  const boxes = packLabels(
    [uItem('u'), square('s')].map((it) => ({ ...it, shape: undefined })),
    DEFAULT_PAGE
  )
  const nested = packLabels([uItem('u'), square('s')], DEFAULT_PAGE)
  expect(nested.labels).toHaveLength(1)
  expect(nested.labels[0].lengthMm).toBeLessThan(boxes.labels[0].lengthMm - 15)
  const s = nested.labels[0].placed.find((p) => p.instanceId === 's')!
  const u = nested.labels[0].placed.find((p) => p.instanceId === 'u')!
  // inside the hollow, with the gap kept to its walls
  expect(s.xMm).toBeGreaterThanOrEqual(u.xMm + 30 + DEFAULT_PAGE.gapMm - 1e-9)
  expect(s.xMm + s.wMm).toBeLessThanOrEqual(u.xMm + 60 - DEFAULT_PAGE.gapMm + 1e-9)
  expect(s.yMm + s.hMm).toBeLessThanOrEqual(u.yMm + 25 - DEFAULT_PAGE.gapMm + 1e-9)
})

test('nested printed areas never overlap and stay inside the edge band', () => {
  const blob = (r: number) => (x: number, y: number) => (x - r) ** 2 + (y - r) ** 2 < r * r
  const items: PackItem[] = []
  for (let i = 0; i < 6; i++) items.push(uItem(`u${i}`))
  for (let i = 0; i < 12; i++)
    items.push({
      ...square(`s${i}`),
      shape: footprintFromRaster(shapeRaster(22, 22, blob(11)), 22, 22),
      wMm: 22,
      hMm: 22
    })
  const r = packLabels(items, DEFAULT_PAGE)
  expect(r.unplaceable).toEqual([])
  let clashes = 0
  for (const label of r.labels) {
    const W = Math.ceil(DEFAULT_PAGE.printableWidthMm * PX_PER_MM),
      H = Math.ceil(label.lengthMm * PX_PER_MM)
    const owner = new Int32Array(W * H).fill(-1)
    label.placed.forEach((p, k) => {
      const item = items.find((it) => it.instanceId === p.instanceId)!
      const inside = item.stickerId === 'u' ? U.inside : blob(11)
      expect(p.xMm).toBeGreaterThanOrEqual(DEFAULT_PAGE.edgeMm - 1e-9)
      expect(p.yMm + p.hMm).toBeLessThanOrEqual(label.lengthMm - DEFAULT_PAGE.edgeMm + 1e-9)
      for (let y = Math.floor(p.yMm * PX_PER_MM); y < Math.ceil((p.yMm + p.hMm) * PX_PER_MM); y++)
        for (
          let x = Math.floor(p.xMm * PX_PER_MM);
          x < Math.ceil((p.xMm + p.wMm) * PX_PER_MM);
          x++
        ) {
          let lx = (x + 0.5) / PX_PER_MM - p.xMm,
            ly = (y + 0.5) / PX_PER_MM - p.yMm
          if (p.rotation === 90) [lx, ly] = [ly, item.hMm - lx]
          if (lx < 0 || ly < 0 || lx > item.wMm || ly > item.hMm || !inside(lx, ly)) continue
          if (owner[y * W + x] !== -1) clashes++
          owner[y * W + x] = k
        }
    })
  }
  expect(clashes).toBe(0)
})

test('shape packing is never worse than box packing', () => {
  const items = Array.from({ length: 9 }, (_, i) => square(`s${i}`))
  const boxes = packLabels(
    items.map((it) => ({ ...it, shape: undefined })),
    DEFAULT_PAGE
  )
  const shaped = packLabels(items, DEFAULT_PAGE)
  expect(shaped.labels.length).toBeLessThanOrEqual(boxes.labels.length)
  expect(shaped.labels[0].lengthMm).toBeLessThanOrEqual(boxes.labels[0].lengthMm + 1e-9)
})

test('a pin nested in a hollow is kept', () => {
  const pinned = { ...square('s'), pinned: { label: 0, xMm: 40, yMm: 2, rotation: 0 as const } }
  const u = { ...uItem('u'), pinned: { label: 0, xMm: 5, yMm: 1.5, rotation: 0 as const } }
  const r = packLabels([u, pinned], DEFAULT_PAGE)
  expect(r.labels[0].placed.find((p) => p.instanceId === 's')).toMatchObject({ xMm: 40, yMm: 2 })
})

test('filling a label with small shaped stickers stays fast', () => {
  const dot = footprintFromRaster(
    shapeRaster(6, 6, (x, y) => (x - 3) ** 2 + (y - 3) ** 2 < 9),
    6,
    6
  )
  const t = performance.now()
  const n = fillCount({ wMm: 6, hMm: 6, shape: dot }, DEFAULT_PAGE)
  expect(performance.now() - t).toBeLessThan(1000)
  expect(n).toBeGreaterThanOrEqual(fillCount({ wMm: 6, hMm: 6 }, DEFAULT_PAGE))
})

test('shape packing of 40 stickers stays fast enough for live relayout', () => {
  const u = uItem('u'),
    sq = square('s')
  const items = Array.from({ length: 40 }, (_, i) => ({ ...(i % 3 ? sq : u), instanceId: `i${i}` }))
  const t = performance.now()
  packLabels(items, DEFAULT_PAGE)
  expect(performance.now() - t).toBeLessThan(250)
})
