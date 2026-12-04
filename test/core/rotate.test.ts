import { expect, test } from 'vitest'
import { rotateImage, rotateMask } from '../../src/core/image/rotate'
import { buildStickers, DEFAULT_SETTINGS } from '../../src/core/sticker'
import { alphaAt, blank, rgbAt, setPx } from '../fixtures'

/** 4 × 2 image, transparent but for a red top-left pixel. */
function marked() {
  const img = blank(4, 2)
  setPx(img, 0, 0, [255, 0, 0])
  return img
}

test('a quarter turn clockwise swaps the sides and takes the top-left corner to the top-right', () => {
  const out = rotateImage(marked(), 90)
  expect([out.width, out.height]).toEqual([2, 4])
  expect(rgbAt(out, 1, 0)).toEqual([255, 0, 0])
  expect(alphaAt(out, 1, 0)).toBe(255)
  expect(alphaAt(out, 0, 0)).toBe(0)
})

test('turning by -90 is a quarter turn counterclockwise, and 0 returns the image itself', () => {
  const img = marked()
  const out = rotateImage(img, -90)
  expect(rgbAt(out, 0, 3)).toEqual([255, 0, 0])
  expect(rotateImage(img, 0)).toBe(img)
  expect(rotateImage(img, 360)).toBe(img)
})

test('45° grows the canvas to fit and leaves the new corners transparent', () => {
  const img = blank(20, 20)
  for (let y = 0; y < 20; y++) for (let x = 0; x < 20; x++) setPx(img, x, y, [0, 0, 255])
  const out = rotateImage(img, 45)
  expect(out.width).toBe(Math.ceil(20 * Math.SQRT2))
  expect(alphaAt(out, 0, 0)).toBe(0)
  expect(alphaAt(out, out.width >> 1, out.height >> 1)).toBe(255)
})

test('a mask turns the same way as an image', () => {
  const m = { width: 4, height: 2, data: new Uint8Array([1, 0, 0, 0, 0, 0, 0, 0]) }
  const out = rotateMask(m, 90)
  expect([out.width, out.height]).toEqual([2, 4])
  expect(Array.from(out.data)).toEqual([0, 1, 0, 0, 0, 0, 0, 0])
})

test('a turned sticker keeps its scale: a wide bar becomes a tall one', () => {
  const bar = blank(220, 70)
  for (let y = 10; y < 60; y++) for (let x = 10; x < 210; x++) setPx(bar, x, y, [200, 30, 30])
  const s = { ...DEFAULT_SETTINGS, heightMm: 10, rimMm: 0, bleedMm: 0 }
  const [flat] = buildStickers(bar, s)
  const [turned] = buildStickers(bar, { ...s, rotationDeg: 90 })
  expect(turned.widthMm).toBeCloseTo(flat.heightMm, 0)
  expect(turned.heightMm).toBeCloseTo(flat.widthMm, 0)
})
