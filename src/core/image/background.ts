import type { Mask, Rgba } from '../types'
import { featureTransform } from './distance'
import { emptyMask, erodeMask, growMask, labelComponents } from './mask'

/** Every channel at least `minChannel`, and the channels within `maxChroma` of each other. */
export function isLightNeutral(
  data: Uint8ClampedArray,
  i: number,
  minChannel: number,
  maxChroma: number
): boolean {
  const r = data[i * 4],
    g = data[i * 4 + 1],
    b = data[i * 4 + 2]
  return Math.min(r, g, b) >= minChannel && Math.max(r, g, b) - Math.min(r, g, b) <= maxChroma
}

/** Pixels visible in `before` that `after` made transparent (what a removal step took). */
export function clearedPixels(before: Rgba, after: Rgba, alphaThreshold: number): Mask {
  const m = emptyMask(before.width, before.height)
  for (let i = 0; i < m.data.length; i++)
    m.data[i] =
      before.data[i * 4 + 3] >= alphaThreshold && after.data[i * 4 + 3] < alphaThreshold ? 1 : 0
  return m
}

/** White art: light enough, and neutral enough not to be a shadow or a colored background. */
const WHITE_ART_MIN_CHANNEL = 215
const WHITE_ART_MAX_CHROMA = 24
/** Directions checked for art on both sides: across, down, and the two diagonals. */
const BAND_DIRS: [number, number][] = [
  [1, 0],
  [0, 1],
  [1, 1],
  [1, -1]
]

/**
 * Puts back white art the background removal took: a white pixel it cleared that has art on two
 * opposite sides within `reachPx` (a white band across a tail, white art with no outline touching
 * a white background). Background beside the art has art on one side only, so it stays removed;
 * a wedge narrower than twice the reach (already inside a joined cut) counts as art. Restores the pixels' original alpha in `img`; returns the art mask with them added.
 */
export function restoreWhiteArt(
  img: Rgba,
  before: Rgba,
  mask: Mask,
  cleared: Mask,
  reachPx: number
): Mask {
  const { width: w, height: h } = mask
  const out: Mask = { width: w, height: h, data: new Uint8Array(mask.data) }
  const artWithin = (x: number, y: number, dx: number, dy: number): boolean => {
    const steps = Math.floor(reachPx / Math.hypot(dx, dy))
    for (let k = 1; k <= steps; k++) {
      const X = x + dx * k,
        Y = y + dy * k
      if (X < 0 || Y < 0 || X >= w || Y >= h) return false
      if (mask.data[Y * w + X]) return true
    }
    return false
  }
  for (let i = 0; i < out.data.length; i++) {
    if (
      !cleared.data[i] ||
      mask.data[i] ||
      !isLightNeutral(img.data, i, WHITE_ART_MIN_CHANNEL, WHITE_ART_MAX_CHROMA)
    )
      continue
    const x = i % w,
      y = (i - x) / w
    if (!BAND_DIRS.some(([dx, dy]) => artWithin(x, y, dx, dy) && artWithin(x, y, -dx, -dy)))
      continue
    out.data[i] = 1
    img.data[i * 4 + 3] = before.data[i * 4 + 3]
  }
  return out
}

/** Share of border pixels that must match the dominant border color for it to count as a flat background. */
const MIN_BORDER_SHARE = 0.6
/** A shadow pixel keeps at least this share of the background's brightness... */
const SHADOW_MIN_RATIO = 0.55
/** ...and darkens all channels by nearly the same ratio. */
const SHADOW_RATIO_SPREAD = 0.08
/** ...and is reached by a color step no larger than this from its neighbour (shadows are soft). */
const SHADOW_MAX_STEP = 14

/**
 * Removes a flat background: flood-fills (4-connected) from border pixels within `tolerance`
 * (max channel delta) of the dominant border color and makes them transparent.
 * Soft drop shadows (the background color darkened evenly) are removed with it.
 * Returns null when under 60% of the border shares that color (no flat background).
 */
export function removeFlatBackground(img: Rgba, tolerance: number): Rgba | null {
  const { width: w, height: h, data } = img
  const border: number[] = []
  for (let x = 0; x < w; x++) border.push(x, (h - 1) * w + x)
  for (let y = 1; y < h - 1; y++) border.push(y * w, y * w + w - 1)

  const buckets = new Map<number, { n: number; r: number; g: number; b: number }>()
  for (const i of border) {
    const r = data[i * 4],
      g = data[i * 4 + 1],
      b = data[i * 4 + 2]
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4)
    const e = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 }
    e.n++
    e.r += r
    e.g += g
    e.b += b
    buckets.set(key, e)
  }
  let top = { n: 0, r: 0, g: 0, b: 0 }
  for (const e of buckets.values()) if (e.n > top.n) top = e
  const bg = [top.r / top.n, top.g / top.n, top.b / top.n]
  const near = (i: number): boolean =>
    Math.abs(data[i * 4] - bg[0]) <= tolerance &&
    Math.abs(data[i * 4 + 1] - bg[1]) <= tolerance &&
    Math.abs(data[i * 4 + 2] - bg[2]) <= tolerance

  // Drop shadows: the background color darkened evenly (all channels by about the same ratio).
  const shadow = (i: number): boolean => {
    const r = [0, 1, 2].map((c) => data[i * 4 + c] / Math.max(1, bg[c]))
    const mean = (r[0] + r[1] + r[2]) / 3
    return (
      mean >= SHADOW_MIN_RATIO &&
      mean <= 1 &&
      Math.max(...r) - Math.min(...r) <= SHADOW_RATIO_SPREAD
    )
  }
  const step = (i: number, from: number): number =>
    Math.max(
      Math.abs(data[i * 4] - data[from * 4]),
      Math.abs(data[i * 4 + 1] - data[from * 4 + 1]),
      Math.abs(data[i * 4 + 2] - data[from * 4 + 2])
    )
  // Shadows fade smoothly, so the flood only enters a shadow pixel by a small color step;
  // a hard edge (a grey outline, grey art) stops it.
  const removable = (i: number, from: number): boolean =>
    near(i) || (shadow(i) && step(i, from) <= SHADOW_MAX_STEP)

  const matching = border.filter(near).length
  if (matching < MIN_BORDER_SHARE * border.length) return null

  const out: Rgba = { width: w, height: h, data: new Uint8ClampedArray(data) }
  const seen = new Uint8Array(w * h)
  const stack: number[] = []
  const visit = (i: number, from: number): void => {
    if (!seen[i] && removable(i, from)) {
      seen[i] = 1
      stack.push(i)
    }
  }
  for (const i of border)
    if (!seen[i] && near(i)) {
      seen[i] = 1
      stack.push(i)
    }
  while (stack.length) {
    const i = stack.pop()!
    out.data[i * 4 + 3] = 0
    const x = i % w
    if (x > 0) visit(i - 1, i)
    if (x < w - 1) visit(i + 1, i)
    if (i >= w) visit(i - w, i)
    if (i < w * (h - 1)) visit(i + w, i)
  }
  return out
}

/** Light, nearly neutral: the white border of a die-cut sticker mockup (and its anti-aliased edge). */
const BORDER_MIN_CHANNEL = 170
const BORDER_MAX_CHROMA = 40
/** Share of the art's outline that must be light for it to count as a sticker border. */
const BORDER_DETECT_SHARE = 0.7
/** The old border is never peeled deeper than this share of the image's larger side. */
const BORDER_MAX_DEPTH = 0.08

/** Pixels this close to the outside are the border's anti-aliased fringe: peeled whatever their color. */
const FRINGE_PX = 3

/** Inside the old border there must be real art: at least this share of a ring not light... */
const ART_MIN_SHARE = 0.6
/** ...and that ring must still be this big compared with the outline ring (not a thin stroke ending). */
const ART_MIN_RING = 0.25
/** Never peel away more than this share of the image's opaque pixels. */
const PEEL_MAX_SHARE = 0.6

/** Mockups often draw a thin line (dark or grey) at the border's outer edge: up to this many px. */
const EDGE_LINE_MAX_PX = 5

/**
 * Peels the white die-cut border off a sticker image (a mockup or a bordered PNG).
 * Walking inward ring by ring (distance from the outside), a border looks like: an optional thin
 * edge line (up to 5 px, any color), then rings that are mostly light and neutral, then a ring
 * that is mostly not light (the art). Light art with nothing darker inside (white lettering,
 * pale shapes) has no such profile and is left alone.
 * Removed: light pixels up to the art, and edge-line pixels that have light border just inside
 * them (so where the art itself reaches the outside, its outline is kept). Returns null when
 * there is no border, or when the peel would remove most of the image.
 */
export function peelBorder(img: Rgba, alphaThreshold: number): Rgba | null {
  const { width: w, height: h, data } = img
  const outsideMask: Mask = { width: w, height: h, data: new Uint8Array(w * h) }
  let opaque = 0
  for (let i = 0; i < w * h; i++) {
    outsideMask.data[i] = data[i * 4 + 3] < alphaThreshold ? 1 : 0
    opaque += 1 - outsideMask.data[i]
  }
  if (opaque === 0 || opaque === w * h) return null
  const { dist, nearest } = featureTransform(outsideMask)
  const light = (i: number): boolean =>
    isLightNeutral(data, i, BORDER_MIN_CHANNEL, BORDER_MAX_CHROMA)
  const maxDepth = Math.max(EDGE_LINE_MAX_PX + 4, Math.round(BORDER_MAX_DEPTH * Math.max(w, h)))
  const ringTotal = new Float64Array(maxDepth + 2),
    ringLight = new Float64Array(maxDepth + 2)
  for (let i = 0; i < w * h; i++) {
    const d = dist[i]
    if (d < 1 || d > maxDepth + 1) continue
    const k = Math.floor(d)
    ringTotal[k]++
    if (light(i)) ringLight[k]++
  }
  const lightShare = (k: number): number => (ringTotal[k] ? ringLight[k] / ringTotal[k] : 0)
  // the border starts within the first few px (after an optional edge line) and stays light for 2+ rings
  let borderStart = -1
  for (let k = 1; k <= EDGE_LINE_MAX_PX + 1; k++)
    if (lightShare(k) >= BORDER_DETECT_SHARE && lightShare(k + 1) >= BORDER_DETECT_SHARE) {
      borderStart = k
      break
    }
  if (borderStart < 0) return null
  let artDepth = -1
  for (let k = borderStart + 2; k <= maxDepth; k++) {
    if (ringTotal[k] < ART_MIN_RING * ringTotal[borderStart]) return null
    if (1 - lightShare(k) >= ART_MIN_SHARE) {
      artDepth = k
      break
    }
  }
  if (artDepth < 0) return null

  /** For an edge-line pixel: is the pixel just past the line, straight inward, light border? */
  const borderInside = (j: number): boolean => {
    const n = nearest[j]
    if (n < 0) return false
    const jx = j % w,
      jy = (j - jx) / w,
      nx = n % w,
      ny = (n - nx) / w
    const len = dist[j] || 1
    const t = (borderStart + 1.5) / len
    const qx = Math.round(nx + (jx - nx) * t),
      qy = Math.round(ny + (jy - ny) * t)
    return qx >= 0 && qy >= 0 && qx < w && qy < h && light(qy * w + qx)
  }
  const seen = new Uint8Array(w * h)
  const stack: number[] = []
  const take = (j: number): boolean =>
    !seen[j] &&
    !outsideMask.data[j] &&
    dist[j] <= artDepth + 1 &&
    (light(j) ||
      (dist[j] < borderStart + 1 && borderInside(j)) ||
      (dist[j] <= FRINGE_PX && light(j)))
  for (let i = 0; i < w * h; i++) if (outsideMask.data[i]) seen[i] = 1
  for (let i = 0; i < w * h; i++)
    if (dist[i] <= 1.5 && take(i)) {
      seen[i] = 1
      stack.push(i)
    }
  const out: Rgba = { width: w, height: h, data: new Uint8ClampedArray(data) }
  let removed = 0
  while (stack.length) {
    const i = stack.pop()!
    out.data[i * 4 + 3] = 0
    removed++
    const x = i % w
    for (const j of [
      x > 0 ? i - 1 : -1,
      x < w - 1 ? i + 1 : -1,
      i >= w ? i - w : -1,
      i < w * (h - 1) ? i + w : -1
    ])
      if (j >= 0 && take(j)) {
        seen[j] = 1
        stack.push(j)
      }
  }
  if (removed === 0 || removed > PEEL_MAX_SHARE * opaque) return null
  return out
}

/** A fragment no thicker than this (px from its edge to its middle) counts as a sliver. */
const SLIVER_MAX_HALF_WIDTH = 2
/** Slivers this pale and neutral are leftovers of a mockup's shadow or edge line, not art. */
const SLIVER_MIN_CHANNEL = 120
const SLIVER_MAX_CHROMA = 30

/**
 * Drops separate thin, pale-grey fragments: the hairlines a mockup's drop shadow or die-cut edge
 * line leaves after background removal. Thin dark or colored strokes (smoke, whiskers) are kept.
 */
export function removePaleSlivers(img: Rgba, m: Mask): { mask: Mask; removed: number } {
  const { labels, count } = labelComponents(m)
  const inv: Mask = { width: m.width, height: m.height, data: new Uint8Array(m.data.length) }
  for (let i = 0; i < inv.data.length; i++) inv.data[i] = m.data[i] ? 0 : 1
  const { dist } = featureTransform(inv)
  const thick = new Uint8Array(count + 1)
  const sumMin = new Float64Array(count + 1),
    sumChroma = new Float64Array(count + 1),
    n = new Float64Array(count + 1)
  for (let i = 0; i < labels.length; i++) {
    const k = labels[i]
    if (!k) continue
    if (dist[i] > SLIVER_MAX_HALF_WIDTH + 0.5) thick[k] = 1
    const r = img.data[i * 4],
      g = img.data[i * 4 + 1],
      b = img.data[i * 4 + 2]
    sumMin[k] += Math.min(r, g, b)
    sumChroma[k] += Math.max(r, g, b) - Math.min(r, g, b)
    n[k]++
  }
  const drop = new Uint8Array(count + 1)
  let removed = 0
  for (let k = 1; k <= count; k++)
    if (
      !thick[k] &&
      sumMin[k] / n[k] >= SLIVER_MIN_CHANNEL &&
      sumChroma[k] / n[k] <= SLIVER_MAX_CHROMA
    ) {
      drop[k] = 1
      removed++
    }
  const mask: Mask = { width: m.width, height: m.height, data: new Uint8Array(m.data.length) }
  for (let i = 0; i < labels.length; i++) mask.data[i] = labels[i] && !drop[labels[i]] ? 1 : 0
  return { mask, removed }
}

/** Thin structures are at most this many px from their edge to their middle. */
const RAIL_HALF_WIDTH = 2.5
/** A rail keeps at least this distance from the main art... */
const RAIL_MIN_GAP_PX = 2
/** ...and a steady one: the spread (interquartile range) of its distances stays under this share of the median. */
const RAIL_MAX_SPREAD = 0.6
const RAIL_MAX_CHROMA = 40
const RAIL_MIN_AREA = 30

/**
 * Drops "rails": thin, neutral-colored lines that run alongside the art at a steady distance.
 * Mockups draw such a line at the die-cut edge; once the white border between it and the art is
 * removed it would otherwise be joined back on. Thin art that points away from the body
 * (whiskers, antennae) has a spread of distances and is kept; detached thin art (a smoke curl)
 * varies in distance too.
 */
export function removeEdgeRails(img: Rgba, m: Mask): { mask: Mask; removed: number } {
  const { width: w, height: h } = m
  const core = growMask(erodeMask(m, RAIL_HALF_WIDTH), RAIL_HALF_WIDTH)
  for (let i = 0; i < core.data.length; i++) core.data[i] &= m.data[i]
  const thin: Mask = { width: w, height: h, data: new Uint8Array(m.data.length) }
  for (let i = 0; i < thin.data.length; i++) thin.data[i] = m.data[i] && !core.data[i] ? 1 : 0
  const { labels, count } = labelComponents(thin)
  const { dist } = featureTransform(core)
  const byComp: number[][] = Array.from({ length: count + 1 }, () => [])
  const chroma = new Float64Array(count + 1)
  for (let i = 0; i < labels.length; i++) {
    const k = labels[i]
    if (!k) continue
    byComp[k].push(dist[i])
    chroma[k] +=
      Math.max(img.data[i * 4], img.data[i * 4 + 1], img.data[i * 4 + 2]) -
      Math.min(img.data[i * 4], img.data[i * 4 + 1], img.data[i * 4 + 2])
  }
  const drop = new Uint8Array(count + 1)
  let removed = 0
  for (let k = 1; k <= count; k++) {
    const d = byComp[k]
    if (
      d.length < RAIL_MIN_AREA ||
      chroma[k] / d.length > RAIL_MAX_CHROMA ||
      !Number.isFinite(d[0])
    )
      continue
    d.sort((a, b) => a - b)
    const q = (f: number): number => d[Math.floor(f * (d.length - 1))]
    const median = q(0.5)
    if (median >= RAIL_MIN_GAP_PX && q(0.75) - q(0.25) <= RAIL_MAX_SPREAD * median) {
      drop[k] = 1
      removed++
    }
  }
  const mask: Mask = { width: w, height: h, data: new Uint8Array(m.data.length) }
  for (let i = 0; i < labels.length; i++) mask.data[i] = m.data[i] && !drop[labels[i]] ? 1 : 0
  return { mask, removed }
}
