import { expect, test } from 'vitest'
import { featureTransform } from '../../src/core/image/distance'
import { cleanHalo, downscale, paintRimAndBleed } from '../../src/core/image/finish'
import { alphaMask, emptyMask, growMask } from '../../src/core/image/mask'
import { blank, disc, rgbAt, setPx } from '../fixtures'

test('featureTransform gives exact Euclidean distance and the nearest site', () => {
  const m = emptyMask(41, 41)
  m.data[20 * 41 + 20] = 1
  const { dist, nearest } = featureTransform(m)
  expect(dist[(20 + 4) * 41 + (20 + 3)]).toBeCloseTo(5, 6)
  expect(nearest[(20 + 4) * 41 + (20 + 3)]).toBe(20 * 41 + 20)
  expect(dist[20 * 41 + 20]).toBe(0)
})

test('growMask grows a disc radius by the given pixels', () => {
  const g = growMask(alphaMask(disc(80, 80, 40, 40, 20), 128), 5)
  const row = Array.from({ length: 80 }, (_, x) => g.data[40 * 80 + x]).reduce((a, b) => a + b, 0)
  const col = Array.from({ length: 80 }, (_, y) => g.data[y * 80 + 40]).reduce((a, b) => a + b, 0)
  expect(Math.abs(row / 2 - 25)).toBeLessThanOrEqual(1)
  expect(Math.abs(col / 2 - 25)).toBeLessThanOrEqual(1)
})

test('cleanHalo replaces a gray fringe with the interior color', () => {
  const img = disc(60, 60, 30, 30, 20, [200, 30, 30])
  const m = alphaMask(img, 128)
  // gray fringe: every mask pixel with a 4-neighbour outside the mask
  for (let y = 1; y < 59; y++)
    for (let x = 1; x < 59; x++) {
      const i = y * 60 + x
      if (m.data[i] && (!m.data[i - 1] || !m.data[i + 1] || !m.data[i - 60] || !m.data[i + 60]))
        setPx(img, x, y, [128, 128, 128])
    }
  const out = cleanHalo(img, m, 1)
  const edgeX = Array.from({ length: 60 }, (_, x) => x).find((x) => m.data[30 * 60 + x])!
  expect(rgbAt(img, edgeX, 30)).toEqual([128, 128, 128])
  expect(rgbAt(out, edgeX, 30)).toEqual([200, 30, 30])
})

test('paintRimAndBleed pads the canvas and fills outside the art', () => {
  const img = disc(40, 40, 20, 20, 10, [255, 0, 0])
  const m = alphaMask(img, 128)
  const ext = paintRimAndBleed(img, m, 3, 1, { kind: 'extend' })
  expect(ext.width).toBe(48)
  // disc right edge is at x=29 in source → 33 in output; 2 px outside is 35
  expect(rgbAt(ext, 35, 24)).toEqual([255, 0, 0])
  const white = paintRimAndBleed(img, m, 3, 1, { kind: 'white' })
  expect(rgbAt(white, 35, 24)).toEqual([255, 255, 255])
  expect(white.data[(24 * 48 + 35) * 4 + 3]).toBe(255)
  const col = paintRimAndBleed(img, m, 3, 1, { kind: 'color', rgb: [0, 0, 255] })
  expect(rgbAt(col, 35, 24)).toEqual([0, 0, 255])
})

test('downscale fits within the max size, or returns the input', () => {
  const big = blank(8000, 8000)
  expect([downscale(big, 2000, 2000).width, downscale(big, 2000, 2000).height]).toEqual([
    2000, 2000
  ])
  const small = blank(100, 50)
  expect(downscale(small, 2000, 2000)).toBe(small)
})
