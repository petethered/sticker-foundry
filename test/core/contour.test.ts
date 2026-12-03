import { expect, test } from 'vitest'
import { simplifyPath, smoothPath, traceOuter } from '../../src/core/geometry/contour'
import { circlePath, rectPath, roundRectPath } from '../../src/core/geometry/shapes'
import { alphaMask } from '../../src/core/image/mask'
import type { Path } from '../../src/core/types'
import { disc, ring } from '../fixtures'

const area = (p: Path): number => {
  let a = 0
  for (let i = 0; i < p.length; i++) {
    const q = p[(i + 1) % p.length]
    a += p[i].x * q.y - q.x * p[i].y
  }
  return a / 2
}
const bounds = (p: Path) => ({
  minX: Math.min(...p.map((q) => q.x)),
  maxX: Math.max(...p.map((q) => q.x)),
  minY: Math.min(...p.map((q) => q.y)),
  maxY: Math.max(...p.map((q) => q.y))
})

test('traceOuter finds one path around a disc with the right area', () => {
  const paths = traceOuter(alphaMask(disc(140, 140, 70, 70, 50), 128))
  expect(paths).toHaveLength(1)
  expect(Math.abs(Math.abs(area(paths[0])) - Math.PI * 2500) / (Math.PI * 2500)).toBeLessThan(0.02)
})

test('traceOuter keeps only the outer ring of a donut', () => {
  expect(traceOuter(alphaMask(ring(100, 100, 50, 50, 40, 20), 128))).toHaveLength(1)
})

test('traceOuter gives one path per separate disc', () => {
  const img = disc(200, 100, 50, 50, 30)
  disc(200, 100, 150, 50, 30, [1, 2, 3], img)
  expect(traceOuter(alphaMask(img, 128))).toHaveLength(2)
})

test('traced paths are clockwise in y-down coordinates, like the shapes', () => {
  const [p] = traceOuter(alphaMask(disc(140, 140, 70, 70, 50), 128))
  expect(area(p)).toBeGreaterThan(0)
  expect(area(circlePath(0, 0, 10))).toBeGreaterThan(0)
  expect(area(rectPath(0, 0, 10, 5))).toBeGreaterThan(0)
})

test('simplifyPath reduces a traced disc to a sane point count', () => {
  const [p] = traceOuter(alphaMask(disc(140, 140, 70, 70, 50), 128))
  const s = simplifyPath(p, 0.5)
  expect(s.length).toBeGreaterThanOrEqual(20)
  expect(s.length).toBeLessThanOrEqual(200)
})

test('smoothPath doubles the points per iteration and cuts the corners', () => {
  const sm = smoothPath(rectPath(0, 0, 10, 10), 2)
  expect(sm).toHaveLength(16)
  expect(bounds(sm)).toEqual({ minX: 0, maxX: 10, minY: 0, maxY: 10 })
  expect(sm.some((p) => (p.x === 0 || p.x === 10) && (p.y === 0 || p.y === 10))).toBe(false)
})

test('roundRectPath spans its box', () => {
  expect(bounds(roundRectPath(0, 0, 100, 50, 10))).toEqual({
    minX: 0,
    maxX: 100,
    minY: 0,
    maxY: 50
  })
})

test('smoothPath caps how far a corner is cut', () => {
  const sm = smoothPath(rectPath(0, 0, 100, 100), 1, 2)
  expect(sm[0]).toEqual({ x: 2, y: 0 })
  expect(sm[1]).toEqual({ x: 98, y: 0 })
})
