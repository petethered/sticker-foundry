import { expect, test } from 'vitest'
import {
  removeEdgeRails,
  removeFlatBackground,
  removePaleSlivers
} from '../../src/core/image/background'
import {
  alphaMask,
  closeMask,
  fillHoles,
  labelComponents,
  removeSpecks
} from '../../src/core/image/mask'
import { alphaAt, disc, maskArea, noise, onWhite, ring, withSpecks } from '../fixtures'

test('removeSpecks drops one-pixel specks and keeps the disc whole', () => {
  const clean = alphaMask(disc(200, 200, 100, 100, 40), 128)
  const specked = alphaMask(withSpecks(disc(200, 200, 100, 100, 40), 25, 3), 128)
  expect(labelComponents(specked).count).toBe(26)
  const { mask, removed } = removeSpecks(specked, 4)
  expect(removed).toBe(25)
  expect(maskArea(mask)).toBe(maskArea(clean))
})

test('fillHoles fills the center of a ring', () => {
  const m = alphaMask(ring(100, 100, 50, 50, 40, 20), 128)
  expect(m.data[50 * 100 + 50]).toBe(0)
  expect(fillHoles(m).data[50 * 100 + 50]).toBe(1)
})

test('closeMask joins two discs 2 px apart', () => {
  const img = disc(100, 60, 30, 30, 18)
  disc(100, 60, 70, 30, 18, [200, 30, 30], img)
  const m = alphaMask(img, 128)
  expect(labelComponents(m).count).toBe(2)
  expect(labelComponents(closeMask(m, 3)).count).toBe(1)
})

test('removeFlatBackground clears a white background', () => {
  const out = removeFlatBackground(onWhite(disc(100, 100, 50, 50, 30)), 12)
  expect(out).not.toBeNull()
  expect(alphaAt(out!, 0, 0)).toBe(0)
  expect(alphaAt(out!, 50, 50)).toBe(255)
})

test('removeFlatBackground returns null for noise', () => {
  expect(removeFlatBackground(noise(80, 80), 12)).toBeNull()
})

test('closeMask treats the area beyond the canvas as empty (no growth toward a near edge)', () => {
  const m = alphaMask(disc(100, 100, 50, 50, 45), 128) // 5 px from each edge
  const closed = closeMask(m, 12)
  expect(maskArea(closed)).toBe(maskArea(m))
})

test('removePaleSlivers drops thin pale-grey fragments and keeps thin dark art', () => {
  const img = disc(200, 100, 50, 50, 30, [200, 40, 40])
  for (let x = 120; x < 190; x++)
    for (const y of [20, 21]) img.data.set([190, 190, 190, 255], (y * 200 + x) * 4) // pale hairline
  for (let x = 120; x < 190; x++)
    for (const y of [70, 71]) img.data.set([20, 20, 20, 255], (y * 200 + x) * 4) // dark thin stroke
  const m = alphaMask(img, 128)
  const { mask, removed } = removePaleSlivers(img, m)
  expect(removed).toBe(1)
  expect(mask.data[20 * 200 + 150]).toBe(0)
  expect(mask.data[70 * 200 + 150]).toBe(1)
  expect(mask.data[50 * 200 + 50]).toBe(1)
})

test('removeEdgeRails drops a thin line running parallel to the art and keeps a whisker pointing out', () => {
  const img = disc(300, 300, 150, 150, 80, [200, 40, 40])
  const put = (x: number, y: number): void =>
    void img.data.set([30, 30, 35, 255], (y * 300 + x) * 4)
  // rail: a 3 px arc 18 px outside the disc, over the top-left quarter, joined to the disc at one end
  for (let a = Math.PI; a <= 1.5 * Math.PI; a += 0.002)
    for (let t = 0; t < 3; t++)
      put(Math.round(150 + (98 + t) * Math.cos(a)), Math.round(150 + (98 + t) * Math.sin(a)))
  for (let r = 80; r < 100; r++) for (let t = -1; t <= 1; t++) put(150 - r, 150 + t)
  // whisker: a 3 px line pointing straight out on the right, 40 px long
  for (let x = 230; x < 270; x++) for (let t = -1; t <= 1; t++) put(x, 150 + t)
  const m = alphaMask(img, 128)
  const { mask } = removeEdgeRails(img, m)
  expect(
    mask.data[Math.round(150 - 99 * Math.SQRT1_2) * 300 + Math.round(150 - 99 * Math.SQRT1_2)]
  ).toBe(0) // rail gone
  expect(mask.data[150 * 300 + 260]).toBe(1) // whisker kept
  expect(mask.data[150 * 300 + 150]).toBe(1) // art kept
})
