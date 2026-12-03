import { contours } from 'd3-contour'
import simplify from 'simplify-js'
import type { Mask, Path } from '../types'

/** Signed shoelace area; positive = clockwise on screen (y down). */
export function signedArea(p: Path): number {
  let a = 0
  for (let i = 0; i < p.length; i++) {
    const q = p[(i + 1) % p.length]
    a += p[i].x * q.y - q.x * p[i].y
  }
  return a / 2
}

/** The outer boundary of each component, in pixel coordinates, clockwise (y down). Holes are ignored. */
export function traceOuter(m: Mask): Path[] {
  const values = Array.from(m.data, (v) => v)
  const [multi] = contours().size([m.width, m.height]).thresholds([0.5])(values)
  const paths: Path[] = []
  for (const polygon of multi.coordinates) {
    const ring = polygon[0].map(([x, y]) => ({ x, y }))
    const last = ring[ring.length - 1]
    if (ring.length > 1 && last.x === ring[0].x && last.y === ring[0].y) ring.pop()
    if (ring.length < 3) continue
    paths.push(signedArea(ring) < 0 ? ring.reverse() : ring)
  }
  return paths
}

/** Douglas-Peucker simplification (simplify-js, high quality), keeping the path closed. */
export function simplifyPath(p: Path, tolerancePx: number): Path {
  if (p.length < 4) return p
  const out = simplify([...p, p[0]], tolerancePx, true)
  out.pop()
  return out.length >= 3 ? out : p
}

/**
 * Chaikin corner cutting on a closed path; each iteration doubles the point count.
 * Each corner is cut at a quarter of the adjoining segment, but never more than `maxCut`,
 * so long straight runs keep their corners close to where they were.
 */
export function smoothPath(p: Path, iterations: number, maxCut = Infinity): Path {
  let cur = p
  for (let k = 0; k < iterations; k++) {
    const next: Path = []
    for (let i = 0; i < cur.length; i++) {
      const a = cur[i]
      const b = cur[(i + 1) % cur.length]
      const len = Math.hypot(b.x - a.x, b.y - a.y)
      const t = len > 0 ? Math.min(0.25, maxCut / len) : 0.25
      next.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })
      next.push({ x: b.x - (b.x - a.x) * t, y: b.y - (b.y - a.y) * t })
    }
    cur = next
  }
  return cur
}
