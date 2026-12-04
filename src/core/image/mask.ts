import type { Mask, Rgba } from '../types'
import { featureTransform } from './distance'

export function emptyMask(width: number, height: number): Mask {
  return { width, height, data: new Uint8Array(width * height) }
}

/** 1 where alpha ≥ threshold. */
export function alphaMask(img: Rgba, threshold: number): Mask {
  const m = emptyMask(img.width, img.height)
  for (let i = 0; i < m.data.length; i++) m.data[i] = img.data[i * 4 + 3] >= threshold ? 1 : 0
  return m
}

/** 8-connected component labels (0 = background, 1..count). `areas[k]` is the pixel count of label k (areas[0] = 0). */
export function labelComponents(m: Mask): { labels: Int32Array; count: number; areas: number[] } {
  const { width: w, height: h, data } = m
  const labels = new Int32Array(w * h)
  const areas = [0]
  const stack: number[] = []
  let count = 0
  for (let start = 0; start < data.length; start++) {
    if (!data[start] || labels[start]) continue
    count++
    let area = 0
    labels[start] = count
    stack.push(start)
    while (stack.length) {
      const i = stack.pop()!
      area++
      const x = i % w
      const y = (i - x) / w
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy
        if (ny < 0 || ny >= h) continue
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx
          if (nx < 0 || nx >= w) continue
          const j = ny * w + nx
          if (data[j] && !labels[j]) {
            labels[j] = count
            stack.push(j)
          }
        }
      }
    }
    areas.push(area)
  }
  return { labels, count, areas }
}

/** Drops components smaller than `minAreaPx`. */
export function removeSpecks(m: Mask, minAreaPx: number): { mask: Mask; removed: number } {
  const { labels, areas } = labelComponents(m)
  const out = emptyMask(m.width, m.height)
  for (let i = 0; i < out.data.length; i++)
    out.data[i] = labels[i] && areas[labels[i]] >= minAreaPx ? 1 : 0
  const removed = areas.filter((a, k) => k > 0 && a < minAreaPx).length
  return { mask: out, removed }
}

/**
 * Drops the art of every group (a connected part of `groups`, which covers the art) whose art
 * area is under `share` of the largest group's. Returns how many groups were dropped.
 */
export function removeTinyPieces(
  m: Mask,
  groups: Mask,
  share: number
): { mask: Mask; removed: number } {
  const { labels, count } = labelComponents(groups)
  const art = new Float64Array(count + 1)
  for (let i = 0; i < labels.length; i++) if (m.data[i]) art[labels[i]]++
  let largest = 0
  for (let k = 1; k <= count; k++) largest = Math.max(largest, art[k])
  const tiny = (k: number): boolean => art[k] > 0 && art[k] < share * largest
  const out = emptyMask(m.width, m.height)
  for (let i = 0; i < out.data.length; i++) out.data[i] = m.data[i] && !tiny(labels[i]) ? 1 : 0
  let removed = 0
  for (let k = 1; k <= count; k++) if (tiny(k)) removed++
  return { mask: out, removed }
}

/** Fills 0-regions that don't reach the border (4-connected). */
export function fillHoles(m: Mask): Mask {
  const { width: w, height: h } = m
  const outside = new Uint8Array(w * h)
  const stack: number[] = []
  const seed = (i: number): void => {
    if (!m.data[i] && !outside[i]) {
      outside[i] = 1
      stack.push(i)
    }
  }
  for (let x = 0; x < w; x++) {
    seed(x)
    seed((h - 1) * w + x)
  }
  for (let y = 0; y < h; y++) {
    seed(y * w)
    seed(y * w + w - 1)
  }
  while (stack.length) {
    const i = stack.pop()!
    const x = i % w
    if (x > 0) seed(i - 1)
    if (x < w - 1) seed(i + 1)
    if (i >= w) seed(i - w)
    if (i < w * (h - 1)) seed(i + w)
  }
  const out = emptyMask(w, h)
  for (let i = 0; i < out.data.length; i++) out.data[i] = outside[i] ? 0 : 1
  return out
}

/** Pixels within `px` of the mask (the mask grown outward by an even distance). */
export function growMask(m: Mask, px: number): Mask {
  const { dist } = featureTransform(m)
  const out = emptyMask(m.width, m.height)
  for (let i = 0; i < out.data.length; i++) out.data[i] = dist[i] <= px ? 1 : 0
  return out
}

/** Mask pixels farther than `px` from any non-mask pixel inside the canvas. */
export function erodeMask(m: Mask, px: number): Mask {
  const inv = emptyMask(m.width, m.height)
  for (let i = 0; i < inv.data.length; i++) inv.data[i] = m.data[i] ? 0 : 1
  const { dist } = featureTransform(inv)
  const out = emptyMask(m.width, m.height)
  for (let i = 0; i < out.data.length; i++) out.data[i] = m.data[i] && dist[i] > px ? 1 : 0
  return out
}

/**
 * Morphological closing (grow then erode, Euclidean) by `radiusPx`; never removes pixels that were set.
 * Works on a canvas padded by the radius, so the area beyond the image edge counts as empty
 * (otherwise art near the edge would be filled out to it).
 */
export function closeMask(m: Mask, radiusPx: number): Mask {
  if (radiusPx <= 0) return m
  const pad = Math.ceil(radiusPx) + 1
  const pw = m.width + 2 * pad
  const padded = emptyMask(pw, m.height + 2 * pad)
  for (let y = 0; y < m.height; y++)
    padded.data.set(m.data.subarray(y * m.width, (y + 1) * m.width), (y + pad) * pw + pad)
  const closedPadded = erodeMask(growMask(padded, radiusPx), radiusPx)
  const closed = emptyMask(m.width, m.height)
  for (let y = 0; y < m.height; y++)
    closed.data.set(
      closedPadded.data.subarray((y + pad) * pw + pad, (y + pad) * pw + pad + m.width),
      y * m.width
    )
  for (let i = 0; i < closed.data.length; i++) closed.data[i] |= m.data[i]
  return closed
}

/** Bounding box of the 1-pixels as [x0, y0, x1, y1) or null when empty. */
export function maskBounds(m: Mask): { x0: number; y0: number; x1: number; y1: number } | null {
  let x0 = m.width,
    y0 = m.height,
    x1 = -1,
    y1 = -1
  for (let y = 0; y < m.height; y++)
    for (let x = 0; x < m.width; x++)
      if (m.data[y * m.width + x]) {
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
      }
  return x1 < 0 ? null : { x0, y0, x1: x1 + 1, y1: y1 + 1 }
}

/** Bounding box [x0, x1) × [y0, y1) of each label 1..count from labelComponents (index 0 unused). */
export function componentBounds(
  labels: Int32Array,
  count: number,
  width: number,
  height: number
): { x0: number; y0: number; x1: number; y1: number }[] {
  const boxes = Array.from({ length: count + 1 }, () => ({ x0: width, y0: height, x1: 0, y1: 0 }))
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const k = labels[y * width + x]
      if (!k) continue
      const b = boxes[k]
      if (x < b.x0) b.x0 = x
      if (y < b.y0) b.y0 = y
      if (x + 1 > b.x1) b.x1 = x + 1
      if (y + 1 > b.y1) b.y1 = y + 1
    }
  return boxes
}
