/** Synthetic image builders for tests (no binary fixtures). */
import type { BuiltSticker } from '../src/core/sticker'
import type { Rgba } from '../src/core/types'

type Rgb = [number, number, number]

export function blank(w: number, h: number): Rgba {
  return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }
}

export function setPx(img: Rgba, x: number, y: number, rgb: Rgb, a = 255): void {
  const i = (y * img.width + x) * 4
  img.data[i] = rgb[0]
  img.data[i + 1] = rgb[1]
  img.data[i + 2] = rgb[2]
  img.data[i + 3] = a
}

export function alphaAt(img: Rgba, x: number, y: number): number {
  return img.data[(y * img.width + x) * 4 + 3]
}

export function rgbAt(img: Rgba, x: number, y: number): Rgb {
  const i = (y * img.width + x) * 4
  return [img.data[i], img.data[i + 1], img.data[i + 2]]
}

/** Opaque filled disc on a transparent canvas. */
export function disc(
  w: number,
  h: number,
  cx: number,
  cy: number,
  r: number,
  rgb: Rgb = [200, 30, 30],
  img = blank(w, h)
): Rgba {
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= r * r) setPx(img, x, y, rgb)
  return img
}

/** Opaque ring (donut) on a transparent canvas. */
export function ring(
  w: number,
  h: number,
  cx: number,
  cy: number,
  rOuter: number,
  rInner: number,
  rgb: Rgb = [30, 30, 200]
): Rgba {
  const img = blank(w, h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const d2 = (x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2
      if (d2 <= rOuter * rOuter && d2 > rInner * rInner) setPx(img, x, y, rgb)
    }
  return img
}

function rng(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

/** Adds `n` isolated one-pixel opaque specks on transparent pixels whose 5×5 neighbourhood is empty. */
export function withSpecks(img: Rgba, n: number, seed = 1): Rgba {
  const rand = rng(seed)
  let placed = 0
  for (let tries = 0; placed < n && tries < 100000; tries++) {
    const x = 2 + Math.floor(rand() * (img.width - 4))
    const y = 2 + Math.floor(rand() * (img.height - 4))
    let empty = true
    for (let dy = -2; dy <= 2 && empty; dy++)
      for (let dx = -2; dx <= 2; dx++) if (alphaAt(img, x + dx, y + dy) > 0) empty = false
    if (!empty) continue
    setPx(img, x, y, [0, 0, 0])
    placed++
  }
  return img
}

/** Composites onto opaque white. */
export function onWhite(img: Rgba): Rgba {
  const out = blank(img.width, img.height)
  for (let i = 0; i < img.data.length; i += 4) {
    const a = img.data[i + 3] / 255
    for (let c = 0; c < 3; c++) out.data[i + c] = Math.round(img.data[i + c] * a + 255 * (1 - a))
    out.data[i + 3] = 255
  }
  return out
}

/** Opaque random-color pixels. */
export function noise(w: number, h: number, seed = 7): Rgba {
  const rand = rng(seed)
  const img = blank(w, h)
  for (let i = 0; i < img.data.length; i += 4) {
    img.data[i] = rand() * 256
    img.data[i + 1] = rand() * 256
    img.data[i + 2] = rand() * 256
    img.data[i + 3] = 255
  }
  return img
}

export function maskArea(m: { data: Uint8Array }): number {
  let n = 0
  for (const v of m.data) n += v
  return n
}

/**
 * A sticker mockup like the samples in test/samples: art (colored disc with a dark outline) inside a
 * white die-cut border, with a soft offset drop shadow, on an opaque flat background, plus noise.
 */
export function mockup(
  opts: {
    size?: number
    artR?: number
    borderPx?: number
    bg?: Rgb
    art?: Rgb
    shadow?: boolean
    seed?: number
  } = {}
): Rgba {
  const size = opts.size ?? 400,
    artR = opts.artR ?? 140,
    border = opts.borderPx ?? 14
  const bg = opts.bg ?? [246, 246, 246],
    art = opts.art ?? [220, 60, 90]
  const c = size / 2,
    rand = rng(opts.seed ?? 11)
  const img = blank(size, size)
  const smooth = (d: number, edge: number): number => Math.min(1, Math.max(0, edge - d + 0.5)) // 1 inside, AA over 1 px
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x + 0.5 - c, y + 0.5 - c)
      // shadow: offset (6, 9), fades over 16 px, darkens the background by up to 30%
      let px: number[] = [...bg]
      if (opts.shadow ?? true) {
        const ds = Math.hypot(x + 0.5 - c - 6, y + 0.5 - c - 9) - (artR + border)
        const k = 1 - 0.3 * Math.min(1, Math.max(0, 1 - ds / 16))
        px = px.map((v) => v * k)
      }
      const inBorder = smooth(d, artR + border)
      px = px.map((v) => v * (1 - inBorder) + 255 * inBorder)
      const inOutline = smooth(d, artR)
      px = px.map((v) => v * (1 - inOutline) + 20 * inOutline)
      const inArt = smooth(d, artR - 4)
      px = px.map((v, i) => v * (1 - inArt) + art[i] * inArt)
      setPx(img, x, y, px.map((v) => Math.max(0, Math.min(255, v + (rand() - 0.5) * 6))) as Rgb)
    }
  return img
}

/** A small built sticker with a rectangular cut 1 mm inside its raster. */
export function fakeSticker(wMm = 10, hMm = 20): BuiltSticker {
  return {
    widthMm: wMm,
    heightMm: hMm,
    raster: disc(20, 40, 10, 20, 9),
    cutPaths: [
      [
        { x: 1, y: 1 },
        { x: wMm - 1, y: 1 },
        { x: wMm - 1, y: hMm - 1 },
        { x: 1, y: hMm - 1 }
      ]
    ],
    removedSpecks: 0,
    droppedPieces: 0,
    sourceDpi: 600,
    warnings: []
  }
}

/** Loads a PNG from test/samples as RGBA. */
export function loadSample(name: string): Rgba {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { readFileSync } = require('node:fs') as typeof import('node:fs')
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { decode } = require('fast-png') as typeof import('fast-png')
  const p = decode(readFileSync(new URL(`./samples/${name}.png`, import.meta.url)))
  const data = new Uint8ClampedArray(p.width * p.height * 4)
  for (let i = 0; i < p.width * p.height; i++)
    for (let c = 0; c < 4; c++)
      data[i * 4 + c] = c < p.channels ? Number(p.data[i * p.channels + c]) : 255
  return { width: p.width, height: p.height, data }
}

/** An opaque image of one color. */
export function solid(w: number, h: number, rgb: Rgb): Rgba {
  const img = blank(w, h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) setPx(img, x, y, rgb)
  return img
}

/** Paints an opaque rectangle [x0, x1) × [y0, y1). */
export function rect(img: Rgba, x0: number, y0: number, x1: number, y1: number, rgb: Rgb): void {
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) setPx(img, x, y, rgb)
}
