import { expect, test } from 'vitest'
import { splitContactSheet } from '../../src/core/image/contactSheet'
import type { Rgba } from '../../src/core/types'
import { alphaAt, blank, disc, rect, rgbAt, solid } from '../fixtures'

type Rgb = [number, number, number]

const COLORS: Rgb[] = [
  [200, 30, 30],
  [30, 160, 30],
  [30, 30, 200],
  [200, 160, 0],
  [160, 0, 160],
  [0, 150, 150]
]

/** 3 × 2 grid of white cells drawn with 4 px black lines, a colored disc in each. */
function grid(): Rgba {
  const img = solid(300, 200, [255, 255, 255])
  for (const x of [0, 98, 198, 296]) rect(img, x, 0, x + 4, 200, [10, 10, 10])
  for (const y of [0, 98, 196]) rect(img, 0, y, 300, y + 4, [10, 10, 10])
  COLORS.forEach((c, k) =>
    disc(300, 200, 50 + (k % 3) * 99, 50 + Math.floor(k / 3) * 97, 30, c, img)
  )
  return img
}

/** The most common opaque color of a piece, as a check of which disc it holds. */
function mainColor(img: Rgba): Rgb {
  const counts = new Map<string, number>()
  for (let y = 0; y < img.height; y++)
    for (let x = 0; x < img.width; x++) {
      const c = rgbAt(img, x, y)
      if (alphaAt(img, x, y) < 128 || Math.min(...c) > 240) continue
      const k = c.join()
      counts.set(k, (counts.get(k) ?? 0) + 1)
    }
  const top = [...counts].sort((a, b) => b[1] - a[1])[0][0]
  return top.split(',').map(Number) as Rgb
}

test('a grid sheet splits into one image per cell, in reading order, without its lines', () => {
  const pieces = splitContactSheet(grid())
  expect(pieces.map((p) => mainColor(p.image))).toEqual(COLORS)
  for (const p of pieces) {
    // no grid line survives: the crop's edges are white
    for (let x = 0; x < p.image.width; x++) {
      expect(Math.min(...rgbAt(p.image, x, 0))).toBeGreaterThan(200)
      expect(Math.min(...rgbAt(p.image, x, p.image.height - 1))).toBeGreaterThan(200)
    }
    expect(p.image.width).toBeLessThan(90)
  }
})

test('stickers scattered on a flat background each come out, and stray dots are left out', () => {
  const img = solid(400, 300, [250, 250, 250])
  const at: [number, number][] = [
    [80, 70],
    [300, 90],
    [120, 220],
    [290, 230]
  ]
  at.forEach(([x, y], k) => disc(400, 300, x, y, 45, COLORS[k], img))
  disc(400, 300, 200, 150, 3, [0, 0, 0], img) // a dot between them
  const pieces = splitContactSheet(img)
  expect(pieces.map((p) => mainColor(p.image))).toEqual(COLORS.slice(0, 4))
})

test('a sheet on a transparent background splits by its opaque parts, staying transparent', () => {
  const img = blank(300, 120)
  disc(300, 120, 60, 60, 40, COLORS[0], img)
  disc(300, 120, 230, 60, 40, COLORS[1], img)
  const pieces = splitContactSheet(img)
  expect(pieces).toHaveLength(2)
  expect(alphaAt(pieces[0].image, 0, 0)).toBe(0)
})

test('a sticker’s nearby small part goes with it rather than being left out', () => {
  const img = solid(300, 200, [255, 255, 255])
  disc(300, 200, 100, 100, 60, COLORS[2], img)
  // a small ball 6 px off the sticker: a clean gap, so it even lands in a cell of its own
  disc(300, 200, 172, 100, 6, COLORS[0], img)
  const [piece, ...rest] = splitContactSheet(img)
  expect(rest).toHaveLength(0)
  expect(piece.box.x1).toBeGreaterThanOrEqual(178)
  expect(rgbAt(piece.image, 172 - piece.box.x0, 100 - piece.box.y0)).toEqual(COLORS[0])
})

test('a blank sheet has nothing in it', () => {
  expect(splitContactSheet(solid(100, 100, [255, 255, 255]))).toEqual([])
})
