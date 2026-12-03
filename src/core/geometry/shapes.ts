import type { Mask, Path } from '../types'

/** All shapes are clockwise on screen (y down). */

export function circlePath(cx: number, cy: number, r: number, segments = 96): Path {
  return Array.from({ length: segments }, (_, i) => {
    const t = (i / segments) * 2 * Math.PI
    return { x: cx + r * Math.cos(t), y: cy + r * Math.sin(t) }
  })
}

export function rectPath(x: number, y: number, w: number, h: number): Path {
  return [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h }
  ]
}

export function roundRectPath(
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  segPerCorner = 12
): Path {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2))
  if (rr === 0) return rectPath(x, y, w, h)
  const corners = [
    { cx: x + w - rr, cy: y + rr, start: -Math.PI / 2 },
    { cx: x + w - rr, cy: y + h - rr, start: 0 },
    { cx: x + rr, cy: y + h - rr, start: Math.PI / 2 },
    { cx: x + rr, cy: y + rr, start: Math.PI }
  ]
  const out: Path = []
  for (const c of corners)
    for (let i = 0; i <= segPerCorner; i++) {
      const t = c.start + (i / segPerCorner) * (Math.PI / 2)
      out.push({ x: c.cx + rr * Math.cos(t), y: c.cy + rr * Math.sin(t) })
    }
  return out
}

/** Fills a closed path into a w × h mask (even-odd, sampled at pixel centers). */
export function rasterizePath(p: Path, w: number, h: number): Mask {
  const m: Mask = { width: w, height: h, data: new Uint8Array(w * h) }
  const xs: number[] = []
  for (let y = 0; y < h; y++) {
    const cy = y + 0.5
    xs.length = 0
    for (let i = 0; i < p.length; i++) {
      const a = p[i],
        b = p[(i + 1) % p.length]
      if ((a.y <= cy && b.y > cy) || (b.y <= cy && a.y > cy))
        xs.push(a.x + ((cy - a.y) / (b.y - a.y)) * (b.x - a.x))
    }
    xs.sort((u, v) => u - v)
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const from = Math.max(0, Math.ceil(xs[k] - 0.5)),
        to = Math.min(w - 1, Math.floor(xs[k + 1] - 0.5))
      for (let x = from; x <= to; x++) m.data[y * w + x] = 1
    }
  }
  return m
}
