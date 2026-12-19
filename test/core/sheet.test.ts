import { describe, expect, test } from 'vitest'
import { DEFAULT_PAGE, packLabels, type PackItem } from '../../src/core/layout/pack'
import {
  buildSheets,
  DEFAULT_SHEET,
  GRID_GUTTER_MM,
  gridCells,
  packSheetInstances,
  placeBuiltInGrid,
  recenterInGrid,
  type SheetItem
} from '../../src/core/layout/sheet'
import { artStats, DEFAULT_SETTINGS } from '../../src/core/sticker'
import { inToMm } from '../../src/core/units'
import { disc } from '../fixtures'

const sq = (id: string, extra: Partial<SheetItem> = {}): SheetItem => ({
  stickerId: id,
  aspect: 1,
  fillRatio: 1,
  heightFrac: 1,
  padMm: 2.25,
  fixedHeightMm: 30,
  ...extra
})
const six = Array.from({ length: 6 }, (_, i) => sq(`s${i}`))
const sheet6 = { ...DEFAULT_SHEET, lengthMm: 152.4 }

test('auto size: six squares on one 6 in sheet, all the same height, as large as fits', () => {
  const r = buildSheets(six, sheet6, DEFAULT_PAGE)
  expect(r.layout.labels).toHaveLength(1)
  const hs = Object.values(r.heights)
  expect(hs).toHaveLength(6)
  expect(new Set(hs.map((h) => h.toFixed(6))).size).toBe(1)
  const s = r.sizeMm! + 0.5
  const box = (s + 2 * 2.25) * 1.02 // sizing keeps a 2% margin
  const bigger: PackItem[] = six.map((it) => ({
    instanceId: it.stickerId,
    stickerId: it.stickerId,
    wMm: box,
    hMm: box
  }))
  const page = { ...DEFAULT_PAGE, length: { mode: 'fixed' as const, mm: 152.4 } }
  expect(packLabels(bigger, page, { allowRotate: false }).labels).toHaveLength(2)
})

test('auto size gives equal visual area across aspects', () => {
  const r = buildSheets(
    [sq('wide', { aspect: 2 }), sq('tall', { aspect: 0.5 })],
    sheet6,
    DEFAULT_PAGE
  )
  const area = (h: number, aspect: number) => h * h * aspect
  expect(Math.abs(area(r.heights.wide, 2) / area(r.heights.tall, 0.5) - 1)).toBeLessThan(0.01)
})

test('below the minimum size the set spills onto more sheets at one shared size', () => {
  const items = Array.from({ length: 40 }, (_, i) => sq(`i${i}`))
  const r = buildSheets(items, { ...DEFAULT_SHEET, lengthMm: 101.6 }, DEFAULT_PAGE)
  expect(r.layout.labels.length).toBeGreaterThan(1)
  expect(r.sizeMm).toBeGreaterThanOrEqual(19.05)
  expect(new Set(Object.values(r.heights).map((h) => h.toFixed(6))).size).toBe(1)
  expect(r.layout.labels.flatMap((l) => l.placed)).toHaveLength(40)
})

test('fixed size keeps each sticker at its own height', () => {
  const items = [sq('a', { fixedHeightMm: 20 }), sq('b', { fixedHeightMm: 35, aspect: 1.5 })]
  const r = buildSheets(items, { ...sheet6, sizing: 'fixed' }, DEFAULT_PAGE)
  expect(r.sizeMm).toBeNull()
  expect(r.heights).toEqual({ a: 20, b: 35 })
})

test('heights are image heights: art height divided by the art share of the image', () => {
  const r = buildSheets([sq('a', { heightFrac: 0.5 }), sq('b')], sheet6, DEFAULT_PAGE)
  expect(r.heights.a).toBeCloseTo(2 * r.heights.b, 6)
})

test('repeat to fill adds copies and stays on one sheet', () => {
  const items = [sq('a'), sq('b')]
  const r = buildSheets(items, { ...sheet6, repeatToFill: true, sizing: 'fixed' }, DEFAULT_PAGE)
  expect(r.layout.labels).toHaveLength(1)
  expect(r.layout.labels[0].placed.length).toBeGreaterThan(2)
})

test('each sheet group is centered in the usable area', () => {
  const r = buildSheets(
    [sq('a', { fixedHeightMm: 20 }), sq('b', { fixedHeightMm: 25 })],
    { ...sheet6, sizing: 'fixed' },
    DEFAULT_PAGE
  )
  for (const l of r.layout.labels) {
    const minX = Math.min(...l.placed.map((p) => p.xMm)),
      maxX = Math.max(...l.placed.map((p) => p.xMm + p.wMm))
    const minY = Math.min(...l.placed.map((p) => p.yMm)),
      maxY = Math.max(...l.placed.map((p) => p.yMm + p.hMm))
    expect(Math.abs((minX + maxX) / 2 - DEFAULT_PAGE.printableWidthMm / 2)).toBeLessThan(0.5)
    expect(Math.abs((minY + maxY) / 2 - l.lengthMm / 2)).toBeLessThan(0.5)
  }
})

test('stickers stay upright unless rotation is allowed', () => {
  const items = Array.from({ length: 9 }, (_, i) => sq(`r${i}`, { aspect: 3 }))
  const r = buildSheets(items, { ...sheet6, allowRotate: false }, DEFAULT_PAGE)
  expect(r.layout.labels.flatMap((l) => l.placed).every((p) => p.rotation === 0)).toBe(true)
})

test('a fixed-size sticker taller than the sheet is unplaceable as too-long', () => {
  const r = buildSheets(
    [sq('tall', { fixedHeightMm: 120, aspect: 0.5 }), sq('ok', { fixedHeightMm: 20 })],
    { ...DEFAULT_SHEET, lengthMm: 101.6, sizing: 'fixed' },
    DEFAULT_PAGE
  )
  expect(r.layout.unplaceable).toEqual([{ instanceId: 'tall', reason: 'too-long' }])
})

test('artStats measures the art box of the cleaned image', () => {
  // disc r=40 in a 200 × 100 canvas: art box 80 × 80, fill ≈ π/4, art is 80% of the image height
  const st = artStats(disc(200, 100, 100, 50, 40), DEFAULT_SETTINGS)
  expect(st.aspect).toBeCloseTo(1, 1)
  expect(Math.abs(st.fillRatio - Math.PI / 4)).toBeLessThan(0.03)
  expect(Math.abs(st.heightFrac - 0.8)).toBeLessThan(0.03)
})

test('packSheetInstances re-packs built sizes on fixed-length sheets, centered', () => {
  const items: PackItem[] = [
    { instanceId: 'a', stickerId: 'a:0', wMm: 30, hMm: 30 },
    { instanceId: 'b', stickerId: 'b:0', wMm: 20, hMm: 40 }
  ]
  const r = packSheetInstances(items, { ...DEFAULT_SHEET, lengthMm: 101.6 }, DEFAULT_PAGE)
  expect(r.labels).toHaveLength(1)
  expect(r.labels[0].lengthMm).toBe(101.6)
  expect(r.labels[0].placed.every((p) => p.rotation === 0)).toBe(true)
  const l = r.labels[0]
  const minX = Math.min(...l.placed.map((p) => p.xMm)),
    maxX = Math.max(...l.placed.map((p) => p.xMm + p.wMm))
  expect(Math.abs((minX + maxX) / 2 - DEFAULT_PAGE.printableWidthMm / 2)).toBeLessThan(0.5)
})

function rng(seed: number): () => number {
  let s = seed >>> 0
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32
}
const randomItems = (seed: number, n: number): SheetItem[] => {
  const r = rng(seed)
  return Array.from({ length: n }, (_, i) =>
    sq(`r${i}`, {
      aspect: 0.6 + r() * 1.2,
      fillRatio: 0.6 + r() * 0.4,
      heightFrac: 0.8 + r() * 0.2
    })
  )
}
const boxesAt = (items: SheetItem[], heights: Record<string, number>, grow: number): PackItem[] =>
  items.map((it) => {
    const h = heights[it.stickerId] * it.heightFrac
    return {
      instanceId: it.stickerId,
      stickerId: it.stickerId,
      wMm: (h * it.aspect + 2 * it.padMm) * grow,
      hMm: (h + 2 * it.padMm) * grow
    }
  })

test('auto size leaves room: stickers 1.5% bigger than estimated still fit on the planned sheets', () => {
  for (let seed = 1; seed <= 12; seed++)
    for (const allowRotate of [false, true]) {
      const items = randomItems(seed, 3 + (seed % 7))
      const sheet = { ...DEFAULT_SHEET, lengthMm: [101.6, 152.4, 304.8][seed % 3], allowRotate }
      const r = buildSheets(items, sheet, DEFAULT_PAGE)
      const page = { ...DEFAULT_PAGE, length: { mode: 'fixed' as const, mm: sheet.lengthMm } }
      const again = packLabels(boxesAt(items, r.heights, 1.015), page, { allowRotate })
      expect(again.labels.length, `seed ${seed} rotate ${allowRotate}`).toBeLessThanOrEqual(
        r.layout.labels.length
      )
      expect(again.unplaceable).toEqual([])
    }
})

test('auto size finds (nearly) the largest size that fits, even where packing is not monotonic', () => {
  for (let seed = 1; seed <= 8; seed++)
    for (const allowRotate of [false, true]) {
      const items = randomItems(seed + 100, 4 + (seed % 5))
      const sheet = { ...DEFAULT_SHEET, lengthMm: 152.4, allowRotate }
      const r = buildSheets(items, sheet, DEFAULT_PAGE)
      const page = { ...DEFAULT_PAGE, length: { mode: 'fixed' as const, mm: sheet.lengthMm } }
      // brute force: the largest equal-area size (0.25 mm steps) that fits on the same sheet count with the same 2% room
      let best = 0
      for (let s = 120; s >= sheet.minSizeMm; s -= 0.25) {
        const hs = Object.fromEntries(
          items.map((it) => [it.stickerId, s / Math.sqrt(it.aspect * it.fillRatio) / it.heightFrac])
        )
        const p = packLabels(boxesAt(items, hs, 1.02), page, { allowRotate })
        if (p.unplaceable.length === 0 && p.labels.length <= r.layout.labels.length) {
          best = s
          break
        }
      }
      expect(r.sizeMm!, `seed ${seed} rotate ${allowRotate}`).toBeGreaterThanOrEqual(best - 0.5)
    }
})

describe('grids', () => {
  const grid = (style: 'grid-2' | 'grid-3', lengthIn: number, items: SheetItem[], extra = {}) =>
    buildSheets(
      items,
      { ...DEFAULT_SHEET, style, lengthMm: inToMm(lengthIn), ...extra },
      DEFAULT_PAGE
    )

  test.each([
    ['grid-2', 4, 4],
    ['grid-2', 6, 6],
    ['grid-2', 12, 12],
    ['grid-3', 4, 9],
    ['grid-3', 6, 12]
  ] as const)('%s on a %i in sheet has %i near-square cells', (style, lengthIn, count) => {
    const cells = gridCells(style === 'grid-2' ? 2 : 3, inToMm(lengthIn), DEFAULT_PAGE)
    expect(cells).toHaveLength(count)
    for (const c of cells) {
      expect(c.w / c.h).toBeGreaterThan(0.85)
      expect(c.w / c.h).toBeLessThan(1.2)
    }
    // 2 mm gutters, inside the printable area
    expect(cells[1].x - (cells[0].x + cells[0].w)).toBeCloseTo(GRID_GUTTER_MM)
    const last = cells[cells.length - 1]
    expect(last.x + last.w).toBeCloseTo(DEFAULT_PAGE.printableWidthMm - DEFAULT_PAGE.edgeMm)
    expect(last.y + last.h).toBeCloseTo(inToMm(lengthIn) - DEFAULT_PAGE.edgeMm)
  })

  test('each sticker fills its own cell, centered, and spills onto a second sheet', () => {
    const items = ['a', 'b', 'c', 'd', 'e'].map((id) => sq(id))
    const r = grid('grid-2', 4, items)
    expect(r.grid?.perSheet).toBe(4)
    expect(r.layout.labels.map((l) => l.placed.length)).toEqual([4, 1])
    const cells = gridCells(2, inToMm(4), DEFAULT_PAGE)
    r.layout.labels[0].placed.forEach((p, k) => {
      const c = cells[k]
      expect(p.xMm + p.wMm / 2).toBeCloseTo(c.x + c.w / 2)
      expect(p.yMm + p.hMm / 2).toBeCloseTo(c.y + c.h / 2)
      expect(p.wMm).toBeLessThanOrEqual(c.w)
      expect(p.hMm).toBeLessThanOrEqual(c.h)
      // fills the cell's shorter side, less the sizing margin
      expect(Math.max(p.wMm / c.w, p.hMm / c.h)).toBeGreaterThan(0.97)
    })
  })

  test('a sticker is turned sideways when that fills its cell better', () => {
    // 2 across on 4 in: cells a little wider than tall
    const cell = gridCells(2, inToMm(4), DEFAULT_PAGE)[0]
    expect(cell.w).toBeGreaterThan(cell.h)
    const tall = grid('grid-2', 4, [sq('t', { aspect: 0.4 })]).layout.labels[0].placed[0]
    const wide = grid('grid-2', 4, [sq('w', { aspect: 2.5 })]).layout.labels[0].placed[0]
    expect(tall.rotation).toBe(90)
    expect(tall.wMm).toBeGreaterThan(tall.hMm)
    expect(wide.rotation).toBe(0)
  })

  test('repeat to fill fills every cell of the last sheet', () => {
    const r = grid('grid-3', 4, [sq('a'), sq('b')], { repeatToFill: true })
    expect(r.layout.labels.map((l) => l.placed.length)).toEqual([9])
    const ids = r.layout.labels[0].placed.map((p) => p.instanceId)
    expect(new Set(ids).size).toBe(9)
  })

  test('the built sticker is re-centered on its cell at the plan’s turn', () => {
    const p = {
      instanceId: 'a',
      stickerId: 'a',
      label: 0,
      xMm: 10,
      yMm: 20,
      rotation: 90 as const,
      wMm: 40,
      hMm: 30
    }
    const q = recenterInGrid(p, 20, 36)
    expect([q.wMm, q.hMm]).toEqual([36, 20])
    expect(q.xMm + q.wMm / 2).toBeCloseTo(30)
    expect(q.yMm + q.hMm / 2).toBeCloseTo(35)
  })

  test('a sticker whose turn is fixed is never turned, in a grid or a packed sheet', () => {
    const tall = sq('t', { aspect: 0.4, fixedTurn: true })
    const g = buildSheets(
      [tall],
      { ...DEFAULT_SHEET, style: 'grid-2', lengthMm: inToMm(4) },
      DEFAULT_PAGE
    )
    expect(g.layout.labels[0].placed[0].rotation).toBe(0)
    const p = buildSheets(
      [tall, sq('u', { aspect: 0.4, fixedTurn: true })],
      { ...DEFAULT_SHEET, allowRotate: true },
      DEFAULT_PAGE
    )
    expect(p.layout.labels.flatMap((l) => l.placed).every((q) => q.rotation === 0)).toBe(true)
  })

  test('a built sticker bigger than its cell is reported, not printed over its neighbours', () => {
    const plan = grid('grid-2', 4, [sq('a'), sq('b')])
    const cell = plan.grid!
    const r = placeBuiltInGrid(
      plan,
      (p) => ({
        instanceId: p.instanceId,
        stickerId: p.stickerId,
        wMm: p.stickerId === 'b' ? cell.wMm + 1 : p.wMm,
        hMm: p.hMm
      }),
      DEFAULT_PAGE
    )
    expect(r.labels[0].placed.map((p) => p.stickerId)).toEqual(['a'])
    expect(r.unplaceable).toEqual([{ instanceId: 'b', reason: 'too-big-for-cell' }])
  })

  test('cells too small for even the rim leave every sticker unplaceable, saying so', () => {
    // a 0.5 in sheet leaves cells about 10 mm tall: a 6 mm rim and bleed each side can't fit
    const r = grid('grid-3', 0.5, [sq('a', { padMm: 6 })])
    expect(r.layout.unplaceable).toEqual([{ instanceId: 'a', reason: 'too-big-for-cell' }])
  })

  test('a page gap wider than 2 mm widens the gutters', () => {
    const cells = gridCells(2, inToMm(4), { ...DEFAULT_PAGE, gapMm: 5 })
    expect(cells[1].x - (cells[0].x + cells[0].w)).toBeCloseTo(5)
  })
})
