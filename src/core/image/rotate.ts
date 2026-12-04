import type { Mask, Rgba } from '../types'

/** An angle in the range [0, 360). */
const normalizeDeg = (deg: number): number => ((deg % 360) + 360) % 360

/** Adds `by` degrees to an angle, keeping it within (-180, 180]. */
export function turnDeg(deg: number, by: number): number {
  const d = normalizeDeg(deg + by)
  return d > 180 ? d - 360 : d
}

/** Canvas size and mapping for turning a w × h image `deg` clockwise, growing to fit it. */
function frame(
  w: number,
  h: number,
  deg: number
): { ow: number; oh: number; source: (x: number, y: number) => [number, number] } {
  const d = normalizeDeg(deg)
  const t = (d * Math.PI) / 180
  const cos = Math.cos(t),
    sin = Math.sin(t)
  // exact for quarter turns, so 90° doesn't gain a row of blank pixels from rounding
  const [ow, oh] =
    d % 90 === 0
      ? d % 180 === 0
        ? [w, h]
        : [h, w]
      : [
          Math.ceil(Math.abs(w * cos) + Math.abs(h * sin) - 1e-9),
          Math.ceil(Math.abs(w * sin) + Math.abs(h * cos) - 1e-9)
        ]
  /** Source position for the center of output pixel (x, y). */
  const source = (x: number, y: number): [number, number] => {
    const dx = x + 0.5 - ow / 2,
      dy = y + 0.5 - oh / 2
    return [dx * cos + dy * sin + w / 2, -dx * sin + dy * cos + h / 2]
  }
  return { ow, oh, source }
}

/**
 * Turns an image `deg` clockwise about its center, on a canvas grown to fit; the new corners are
 * transparent. Bilinear, premultiplied (so transparent pixels don't darken edges). 0° returns `img`.
 */
export function rotateImage(img: Rgba, deg: number): Rgba {
  if (normalizeDeg(deg) === 0) return img
  const { width: w, height: h, data } = img
  const { ow, oh, source } = frame(w, h, deg)
  const out: Rgba = { width: ow, height: oh, data: new Uint8ClampedArray(ow * oh * 4) }
  const acc = [0, 0, 0, 0]
  for (let y = 0; y < oh; y++)
    for (let x = 0; x < ow; x++) {
      const [sx, sy] = source(x, y)
      const fx = sx - 0.5,
        fy = sy - 0.5
      const x0 = Math.floor(fx),
        y0 = Math.floor(fy)
      const ax = fx - x0,
        ay = fy - y0
      acc.fill(0)
      for (const [px, py, wt] of [
        [x0, y0, (1 - ax) * (1 - ay)],
        [x0 + 1, y0, ax * (1 - ay)],
        [x0, y0 + 1, (1 - ax) * ay],
        [x0 + 1, y0 + 1, ax * ay]
      ]) {
        if (wt === 0 || px < 0 || py < 0 || px >= w || py >= h) continue
        const i = (py * w + px) * 4
        const a = data[i + 3] * wt
        acc[0] += data[i] * a
        acc[1] += data[i + 1] * a
        acc[2] += data[i + 2] * a
        acc[3] += a
      }
      const o = (y * ow + x) * 4
      if (acc[3] > 0) for (let c = 0; c < 3; c++) out.data[o + c] = Math.round(acc[c] / acc[3])
      out.data[o + 3] = Math.round(acc[3])
    }
  return out
}

/** Turns a mask `deg` clockwise the same way as rotateImage (nearest pixel). */
export function rotateMask(m: Mask, deg: number): Mask {
  if (normalizeDeg(deg) === 0) return m
  const { width: w, height: h } = m
  const { ow, oh, source } = frame(w, h, deg)
  const out: Mask = { width: ow, height: oh, data: new Uint8Array(ow * oh) }
  for (let y = 0; y < oh; y++)
    for (let x = 0; x < ow; x++) {
      const [sx, sy] = source(x, y)
      const px = Math.floor(sx),
        py = Math.floor(sy)
      if (px >= 0 && py >= 0 && px < w && py < h) out.data[y * ow + x] = m.data[py * w + px]
    }
  return out
}
