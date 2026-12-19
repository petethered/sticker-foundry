import { expect, test } from 'vitest'
import {
  DEFAULT_PAGE,
  expandQuantities,
  fillCount,
  fitScale,
  fullWidthArtHeight,
  insideUsable,
  oversizeFitHeight,
  packLabels,
  type PackItem,
  type Placed
} from '../../src/core/layout/pack'

const items = (n: number, w: number, h: number, prefix = 's'): PackItem[] =>
  Array.from({ length: n }, (_, i) => ({
    instanceId: `${prefix}${i}`,
    stickerId: prefix,
    wMm: w,
    hMm: h
  }))

const overlaps = (a: Placed, b: Placed, gap: number): boolean =>
  a.xMm < b.xMm + b.wMm + gap - 1e-9 &&
  b.xMm < a.xMm + a.wMm + gap - 1e-9 &&
  a.yMm < b.yMm + b.hMm + gap - 1e-9 &&
  b.yMm < a.yMm + a.hMm + gap - 1e-9

test('ten 25 mm squares fit on one auto-length label (4 rows of 3) without overlap', () => {
  const r = packLabels(items(10, 25, 25), DEFAULT_PAGE)
  expect(r.labels).toHaveLength(1)
  expect(r.labels[0].lengthMm).toBeGreaterThanOrEqual(106)
  expect(r.labels[0].lengthMm).toBeLessThanOrEqual(110)
  const p = r.labels[0].placed
  expect(p).toHaveLength(10)
  for (let i = 0; i < p.length; i++)
    for (let j = i + 1; j < p.length; j++)
      expect(overlaps(p[i], p[j], DEFAULT_PAGE.gapMm)).toBe(false)
})

test('every placed rect stays inside the edge band', () => {
  const r = packLabels(
    [...items(7, 30, 18, 'a'), ...items(5, 12, 40, 'b'), ...items(3, 60, 22, 'c')],
    DEFAULT_PAGE
  )
  const e = DEFAULT_PAGE.edgeMm
  for (const label of r.labels)
    for (const p of label.placed) {
      expect(p.xMm).toBeGreaterThanOrEqual(e - 1e-9)
      expect(p.yMm).toBeGreaterThanOrEqual(e - 1e-9)
      expect(p.xMm + p.wMm).toBeLessThanOrEqual(DEFAULT_PAGE.printableWidthMm - e + 1e-9)
      expect(p.yMm + p.hMm).toBeLessThanOrEqual(label.lengthMm - e + 1e-9)
    }
})

test('an item wider than the usable width is rotated to fit', () => {
  const r = packLabels(items(1, 110, 30), DEFAULT_PAGE)
  expect(r.unplaceable).toEqual([])
  expect(r.labels[0].placed[0].rotation).toBe(90)
  expect(r.labels[0].placed[0].wMm).toBe(30)
})

test('an item whose turn is fixed is never rotated, even when that is the only way it fits', () => {
  const r = packLabels(
    items(1, 110, 30).map((it) => ({ ...it, fixedTurn: true })),
    DEFAULT_PAGE
  )
  expect(r.unplaceable.map((u) => u.reason)).toEqual(['too-wide'])
  const tall = items(4, 20, 60).map((it) => ({ ...it, fixedTurn: true }))
  const placed = packLabels(tall, DEFAULT_PAGE).labels.flatMap((l) => l.placed)
  expect(placed.every((p) => p.rotation === 0)).toBe(true)
})

test('fitScale and oversizeFitHeight count only upright for a fixed turn', () => {
  const page = { ...DEFAULT_PAGE, length: { mode: 'fixed' as const, mm: 50 } }
  // a tall sticker on a short label: far larger turned sideways than upright
  expect(fitScale(40, 100, page, true)).toBeLessThan(fitScale(40, 100, page))
  const free = oversizeFitHeight(100, [{ wMm: 40, hMm: 110 }], 2, page)!
  const fixed = oversizeFitHeight(100, [{ wMm: 40, hMm: 110 }], 2, page, true)!
  expect(fixed).toBeLessThan(free)
})

test('fillCount copies fill exactly one fixed-length label', () => {
  const page = { ...DEFAULT_PAGE, length: { mode: 'fixed' as const, mm: 101.6 } }
  const n = fillCount({ wMm: 25, hMm: 25 }, page)
  expect(n).toBe(9)
  expect(packLabels(items(n, 25, 25), page).labels).toHaveLength(1)
  expect(packLabels(items(n + 1, 25, 25), page).labels).toHaveLength(2)
  expect(packLabels(items(n, 25, 25), page).labels[0].lengthMm).toBe(101.6)
})

test('oversized items are unplaceable with a reason and the rest still place (Review Focus 2)', () => {
  const r = packLabels(
    [...items(1, 120, 120, 'big'), ...items(1, 50, 320, 'long'), ...items(3, 20, 20, 'ok')],
    DEFAULT_PAGE
  )
  expect(r.unplaceable).toEqual([
    { instanceId: 'big0', reason: 'too-wide' },
    { instanceId: 'long0', reason: 'too-long' }
  ])
  expect(r.labels.flatMap((l) => l.placed)).toHaveLength(3)
})

test('a pinned item keeps its exact position and label', () => {
  const pinned: PackItem = {
    instanceId: 'pin',
    stickerId: 'p',
    wMm: 20,
    hMm: 20,
    pinned: { label: 1, xMm: 40, yMm: 30, rotation: 0 }
  }
  const r = packLabels([...items(4, 20, 20), pinned], DEFAULT_PAGE)
  const p = r.labels[1].placed.find((q) => q.instanceId === 'pin')!
  expect([p.xMm, p.yMm, p.rotation, p.label]).toEqual([40, 30, 0, 1])
  for (const q of r.labels[1].placed)
    if (q !== p) expect(overlaps(p, q, DEFAULT_PAGE.gapMm)).toBe(false)
})

test('expandQuantities repeats each sticker qty × setRepeats times', () => {
  const out = expandQuantities(
    [
      { stickerId: 'a', wMm: 10, hMm: 10, qty: 3 },
      { stickerId: 'b', wMm: 10, hMm: 10, qty: 2 }
    ],
    2
  )
  expect(out).toHaveLength(10)
  expect(new Set(out.map((i) => i.instanceId)).size).toBe(10)
})

test('usedPct counts the 9.5 mm feed per label', () => {
  const page = { ...DEFAULT_PAGE, length: { mode: 'fixed' as const, mm: 50 } }
  const r = packLabels(items(1, 20, 20), page)
  expect(r.usedPct).toBeCloseTo((400 / ((50 + 9.5) * 107.95)) * 100, 6)
})

test('auto label lengths are whole hundredths of an inch, so the PDF and cut header agree', () => {
  for (const h of [25, 17.3, 41.07]) {
    const [label] = packLabels(items(1, 20, h), DEFAULT_PAGE).labels
    const len = label.lengthMm
    expect(Math.abs((len / 25.4) * 100 - Math.round((len / 25.4) * 100))).toBeLessThan(1e-9)
    expect(len).toBeGreaterThanOrEqual(label.placed[0].yMm + label.placed[0].hMm + 1.27 - 1e-9)
  }
})

test('a pin that no longer fits the page is laid out normally instead', () => {
  // rotated 90 × 30 sticker pinned near the right edge would run past the printable width
  const it: PackItem = {
    instanceId: 'p',
    stickerId: 'p',
    wMm: 30,
    hMm: 90,
    pinned: { label: 0, xMm: 90, yMm: 10, rotation: 0 }
  }
  const r = packLabels([it], DEFAULT_PAGE)
  const p = r.labels[0].placed[0]
  expect(p.xMm + p.wMm).toBeLessThanOrEqual(
    DEFAULT_PAGE.printableWidthMm - DEFAULT_PAGE.edgeMm + 1e-9
  )
})

test('a pin on a far label does not leave empty labels, and auto length never exceeds 12 in', () => {
  const it: PackItem = {
    instanceId: 'p',
    stickerId: 'p',
    wMm: 90,
    hMm: 30,
    pinned: { label: 2, xMm: 5, yMm: 250, rotation: 90 }
  }
  const r = packLabels([it], DEFAULT_PAGE)
  expect(r.labels).toHaveLength(1)
  expect(r.labels.every((l) => l.placed.length > 0)).toBe(true)
  expect(r.labels[0].lengthMm).toBeLessThanOrEqual(DEFAULT_PAGE.maxLengthMm)
})

test('overlapping pins: the second one is laid out normally', () => {
  const a: PackItem = {
    instanceId: 'a',
    stickerId: 's',
    wMm: 20,
    hMm: 20,
    pinned: { label: 0, xMm: 10, yMm: 10, rotation: 0 }
  }
  const b: PackItem = {
    instanceId: 'b',
    stickerId: 's',
    wMm: 20,
    hMm: 20,
    pinned: { label: 0, xMm: 15, yMm: 15, rotation: 0 }
  }
  const p = packLabels([a, b], DEFAULT_PAGE).labels.flatMap((l) => l.placed)
  expect(p.find((q) => q.instanceId === 'a')).toMatchObject({ xMm: 10, yMm: 10 })
  const pb = p.find((q) => q.instanceId === 'b')!
  expect(
    overlaps(
      p.find((q) => q.instanceId === 'a')!,
      pb,
      DEFAULT_PAGE.gapMm
    )
  ).toBe(false)
})

test('fitScale scales a sticker to fit the label length in use, in its best orientation', () => {
  const fixed4in = { ...DEFAULT_PAGE, length: { mode: 'fixed' as const, mm: 101.6 } }
  const s = fitScale(50, 200, fixed4in)
  expect(Math.min(50 * s, 200 * s)).toBeLessThanOrEqual(99.06)
  expect(packLabels(items(1, 50 * s, 200 * s), fixed4in).unplaceable).toEqual([])
  expect(fitScale(10, 10, DEFAULT_PAGE)).toBeGreaterThan(1)
})

test('insideUsable is the edge-band rule', () => {
  expect(insideUsable({ xMm: 1.27, yMm: 1.27, wMm: 10, hMm: 10 }, DEFAULT_PAGE, 50)).toBe(true)
  expect(insideUsable({ xMm: 1, yMm: 5, wMm: 10, hMm: 10 }, DEFAULT_PAGE, 50)).toBe(false)
  expect(insideUsable({ xMm: 5, yMm: 40, wMm: 10, hMm: 10 }, DEFAULT_PAGE, 50)).toBe(false)
})

test('a label holding one sticker centers it across the width', () => {
  const [label] = packLabels(items(1, 20, 20), DEFAULT_PAGE).labels
  expect(label.placed[0].xMm).toBeCloseTo((DEFAULT_PAGE.printableWidthMm - 20) / 2, 9)
})

test('a lone pinned sticker stays where it was put', () => {
  const it: PackItem = {
    instanceId: 'p',
    stickerId: 'p',
    wMm: 20,
    hMm: 20,
    pinned: { label: 0, xMm: 5, yMm: 5, rotation: 0 }
  }
  expect(packLabels([it], DEFAULT_PAGE).labels[0].placed[0].xMm).toBe(5)
})

test('labels with several stickers are not shifted', () => {
  const [label] = packLabels(items(2, 20, 20), DEFAULT_PAGE).labels
  expect(Math.min(...label.placed.map((p) => p.xMm))).toBeCloseTo(DEFAULT_PAGE.edgeMm, 9)
})

test('fullWidthArtHeight makes the whole sticker, rim and bleed included, 90% of the label width', () => {
  // art 40 mm tall and 20 mm wide, 2 mm of rim and bleed on each side
  const h = fullWidthArtHeight(40, { wMm: 24, hMm: 44 }, 2, DEFAULT_PAGE)
  expect((h / 40) * 20 + 4).toBeCloseTo(DEFAULT_PAGE.printableWidthMm * 0.9, 6)
})

test('fullWidthArtHeight stops at the longest label a tall sticker allows', () => {
  const fixed4in = { ...DEFAULT_PAGE, length: { mode: 'fixed' as const, mm: 101.6 } }
  const h = fullWidthArtHeight(40, { wMm: 14, hMm: 44 }, 2, fixed4in)
  expect(h + 4).toBeCloseTo(101.6 - 2 * DEFAULT_PAGE.edgeMm, 6)
})

test('oversizeFitHeight shrinks a sticker too big for the label to the largest that fits', () => {
  const page = { ...DEFAULT_PAGE, length: { mode: 'fixed' as const, mm: 100 } }
  const w = page.printableWidthMm - 2 * page.edgeMm
  expect(oversizeFitHeight(50, [{ wMm: 40, hMm: 52 }], 1, page)).toBeNull()
  // 150 × 78 mm art + 1 mm pad a side fits neither way; turned, it can be largest
  const h = oversizeFitHeight(150, [{ wMm: 80, hMm: 152 }], 1, page)!
  const scaled = { w: (78 * h) / 150 + 2, h: h + 2 }
  const l = 100 - 2 * page.edgeMm
  expect(scaled.h).toBeLessThanOrEqual(w) // its height runs across the label
  expect(scaled.w).toBeLessThanOrEqual(l)
  expect(scaled.h).toBeGreaterThan(w * 0.97)
  // too wide in both orientations on an auto-length label: the width limits it
  const wide = oversizeFitHeight(100, [{ wMm: 402, hMm: 202 }], 1, DEFAULT_PAGE)!
  expect(wide / 2 + 2).toBeLessThanOrEqual(w)
})

test('oversizeFitHeight gives up when the rim and bleed alone fill the label', () => {
  const page = { ...DEFAULT_PAGE, length: { mode: 'fixed' as const, mm: 20 } }
  expect(oversizeFitHeight(50, [{ wMm: 60, hMm: 60 }], 12, page)).toBeNull()
})
