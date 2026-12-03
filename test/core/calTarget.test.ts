import { expect, test } from 'vitest'
import { calibrationTarget, RING_COLORS, ringTarget } from '../../src/core/printer/calTarget'
import { labelCutPaths } from '../../src/core/render/labelPdf'

test('the target is the printer-verified registration test: three 1/2 in squares on a 4 in label', () => {
  const t = calibrationTarget()
  expect(t.label.lengthMm).toBe(101.6)
  expect(t.squares.map((s) => [s.id, s.xMm, s.yMm, s.sizeMm])).toEqual([
    ['A', 12.7, 12.7, 12.7],
    ['B', 82.55, 12.7, 12.7],
    ['C', 47.625, 76.2, 12.7]
  ])
  const paths = labelCutPaths(t.label, t.stickers)
  expect(paths).toHaveLength(3)
  expect(paths[0]).toEqual([
    { x: 12.7, y: 12.7 },
    { x: 25.4, y: 12.7 },
    { x: 25.4, y: 25.4 },
    { x: 12.7, y: 25.4 }
  ])
})

test('the target can be made for other label lengths, with square C 25.4 mm above the end', () => {
  const t = calibrationTarget(50.8)
  expect(t.label.lengthMm).toBe(50.8)
  expect(t.squares.find((s) => s.id === 'C')!.yMm).toBeCloseTo(25.4, 9)
  expect(calibrationTarget(203.2).squares.find((s) => s.id === 'C')!.yMm).toBeCloseTo(177.8, 9)
})

test('ring target: 0.5 mm color rings on both sides of each cut edge', () => {
  const t = ringTarget(101.6)
  const paths = labelCutPaths(t.label, t.stickers)
  expect(paths[0]).toEqual([
    { x: 12.7, y: 12.7 },
    { x: 25.4, y: 12.7 },
    { x: 25.4, y: 25.4 },
    { x: 12.7, y: 25.4 }
  ])
  const a = t.label.placed[0]
  const st = t.stickers.get(a.stickerId)!
  const px = st.raster.width / st.widthMm
  // color at page position (x, y) mm, inside A's raster
  const at = (x: number, y: number): number[] => {
    const i = (Math.floor((y - a.yMm) * px) * st.raster.width + Math.floor((x - a.xMm) * px)) * 4
    return [...st.raster.data.slice(i, i + 3)]
  }
  const mid = 12.7 + 6.35
  expect(at(mid, 12.7 - 0.25)).toEqual(RING_COLORS.outside[0].rgb) // just outside the top edge
  expect(at(mid, 12.7 - 1.75)).toEqual(RING_COLORS.outside[3].rgb)
  expect(at(mid, 12.7 + 0.25)).toEqual(RING_COLORS.inside[0].rgb) // just inside the top edge
  expect(at(mid, 12.7 + 1.25)).toEqual(RING_COLORS.inside[2].rgb)
  expect(at(25.4 + 0.75, mid)).toEqual(RING_COLORS.outside[1].rgb) // right edge, 0.5-1 mm outside
})
