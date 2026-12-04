import type { Mask, Rgba } from '../types'
import { featureTransform } from './distance'
import { emptyMask, erodeMask, growMask } from './mask'

export type RimFill =
  { kind: 'white' } | { kind: 'color'; rgb: [number, number, number] } | { kind: 'extend' }

/**
 * Halo cleanup: mask pixels within `px` of the mask edge take the color of the nearest pixel
 * of the mask eroded by `px`, with alpha 255. Leaves the image alone if erosion leaves nothing.
 */
export function cleanHalo(img: Rgba, m: Mask, px: number): Rgba {
  const out: Rgba = { width: img.width, height: img.height, data: new Uint8ClampedArray(img.data) }
  if (px <= 0) return out
  const core = erodeMask(m, px)
  const { nearest } = featureTransform(core)
  for (let i = 0; i < m.data.length; i++) {
    if (!m.data[i] || core.data[i]) continue
    const s = nearest[i]
    if (s < 0) return out
    out.data[i * 4] = img.data[s * 4]
    out.data[i * 4 + 1] = img.data[s * 4 + 1]
    out.data[i * 4 + 2] = img.data[s * 4 + 2]
    out.data[i * 4 + 3] = 255
  }
  return out
}

/** Pads `m` with `pad` zero pixels on every side. */
export function padMask(m: Mask, pad: number): Mask {
  const w = m.width + 2 * pad
  const out = emptyMask(w, m.height + 2 * pad)
  for (let y = 0; y < m.height; y++)
    out.data.set(m.data.subarray(y * m.width, (y + 1) * m.width), (y + pad) * w + pad)
  return out
}

/**
 * Paints the print raster over `area`: the source is composited over the fill (white, a color,
 * or the nearest `art` pixel's color), at full alpha. Pixels outside `area` are transparent.
 * All three inputs share one size.
 */
export function fillOutside(img: Rgba, art: Mask, area: Mask, fill: RimFill): Rgba {
  const { width: w, height: h } = art
  const nearest = fill.kind === 'extend' ? featureTransform(art).nearest : null
  const out: Rgba = { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }
  for (let i = 0; i < w * h; i++) {
    if (!area.data[i]) continue
    const o = i * 4
    let base: readonly number[] = [255, 255, 255]
    if (fill.kind === 'color') base = fill.rgb
    else if (nearest && nearest[i] >= 0)
      base = [img.data[nearest[i] * 4], img.data[nearest[i] * 4 + 1], img.data[nearest[i] * 4 + 2]]
    const a = img.data[o + 3] / 255
    for (let c = 0; c < 3; c++)
      out.data[o + c] = Math.round(img.data[o + c] * a + base[c] * (1 - a))
    out.data[o + 3] = 255
  }
  return out
}

/** Copies `img` onto a canvas padded by `pad` transparent pixels on every side. */
export function padImage(img: Rgba, pad: number): Rgba {
  const w = img.width + 2 * pad
  const out: Rgba = {
    width: w,
    height: img.height + 2 * pad,
    data: new Uint8ClampedArray(w * (img.height + 2 * pad) * 4)
  }
  for (let y = 0; y < img.height; y++)
    out.data.set(
      img.data.subarray(y * img.width * 4, (y + 1) * img.width * 4),
      ((y + pad) * w + pad) * 4
    )
  return out
}

/**
 * The print raster: the canvas padded by rim + bleed on every side, with everything within
 * rim + bleed of the art mask filled (see fillOutside) and the rest transparent.
 */
export function paintRimAndBleed(
  img: Rgba,
  m: Mask,
  rimPx: number,
  bleedPx: number,
  fill: RimFill
): Rgba {
  const pad = Math.ceil(rimPx + bleedPx)
  const art = padMask(m, pad)
  return fillOutside(padImage(img, pad), art, growMask(art, rimPx + bleedPx), fill)
}

/** Box-filter downscale (premultiplied) to fit within maxW × maxH; returns `img` itself if it already fits. */
export function downscale(img: Rgba, maxW: number, maxH: number): Rgba {
  const { width: w, height: h, data } = img
  const s = Math.min(maxW / w, maxH / h)
  if (s >= 1) return img
  const ow = Math.max(1, Math.round(w * s)),
    oh = Math.max(1, Math.round(h * s))
  const out: Rgba = { width: ow, height: oh, data: new Uint8ClampedArray(ow * oh * 4) }
  const colOf = new Int32Array(w)
  for (let x = 0; x < w; x++) colOf[x] = Math.min(ow - 1, Math.floor((x * ow) / w))
  const acc = new Float64Array(ow * 4)
  const cnt = new Float64Array(ow)
  const flush = (oy: number): void => {
    for (let ox = 0; ox < ow; ox++) {
      const o = (oy * ow + ox) * 4
      const a = acc[ox * 4 + 3]
      if (a > 0) for (let c = 0; c < 3; c++) out.data[o + c] = Math.round(acc[ox * 4 + c] / a)
      out.data[o + 3] = Math.round(a / cnt[ox])
    }
    acc.fill(0)
    cnt.fill(0)
  }
  let cur = 0
  for (let y = 0; y < h; y++) {
    const oy = Math.min(oh - 1, Math.floor((y * oh) / h))
    if (oy !== cur) {
      flush(cur)
      cur = oy
    }
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      const ox = colOf[x]
      const a = data[i + 3]
      acc[ox * 4] += data[i] * a
      acc[ox * 4 + 1] += data[i + 1] * a
      acc[ox * 4 + 2] += data[i + 2] * a
      acc[ox * 4 + 3] += a
      cnt[ox]++
    }
  }
  flush(cur)
  return out
}

/** The image within [x0, x1) × [y0, y1). */
export function cropImage(img: Rgba, x0: number, y0: number, x1: number, y1: number): Rgba {
  const w = x1 - x0,
    h = y1 - y0
  const out: Rgba = { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }
  for (let y = 0; y < h; y++)
    out.data.set(
      img.data.subarray(((y + y0) * img.width + x0) * 4, ((y + y0) * img.width + x1) * 4),
      y * w * 4
    )
  return out
}

/** The mask within [x0, x1) × [y0, y1). */
export function cropMask(m: Mask, x0: number, y0: number, x1: number, y1: number): Mask {
  const w = x1 - x0,
    out = emptyMask(w, y1 - y0)
  for (let y = 0; y < out.height; y++)
    out.data.set(m.data.subarray((y + y0) * m.width + x0, (y + y0) * m.width + x1), y * w)
  return out
}
