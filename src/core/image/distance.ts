import type { Mask } from '../types'

const INF = 1e20

/**
 * Exact 1-D squared distance transform (Felzenszwalb & Huttenlocher) with argmin tracking.
 * f[i] is the cost at i (INF = no site); site[i] is carried through to the output.
 */
function edt1d(
  f: Float64Array,
  site: Int32Array,
  n: number,
  d: Float64Array,
  outSite: Int32Array,
  v: Int32Array,
  z: Float64Array
): void {
  let k = -1
  for (let q = 0; q < n; q++) {
    if (f[q] >= INF) continue
    if (k < 0) {
      k = 0
      v[0] = q
      z[0] = -INF
      z[1] = INF
      continue
    }
    let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k])
    while (s <= z[k]) {
      k--
      if (k < 0) break
      s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k])
    }
    if (k < 0) {
      k = 0
      v[0] = q
      z[0] = -INF
      z[1] = INF
      continue
    }
    k++
    v[k] = q
    z[k] = s
    z[k + 1] = INF
  }
  if (k < 0) {
    for (let q = 0; q < n; q++) {
      d[q] = INF
      outSite[q] = -1
    }
    return
  }
  let j = 0
  for (let q = 0; q < n; q++) {
    while (z[j + 1] < q) j++
    d[q] = (q - v[j]) ** 2 + f[v[j]]
    outSite[q] = site[v[j]]
  }
}

/**
 * Exact Euclidean distance from every pixel to the nearest 1-pixel of `m`, plus that pixel's index.
 * With no 1-pixels at all, dist is Infinity and nearest is -1 everywhere.
 */
export function featureTransform(m: Mask): { dist: Float32Array; nearest: Int32Array } {
  const { width: w, height: h } = m
  const n = Math.max(w, h)
  const f = new Float64Array(n),
    d = new Float64Array(n),
    z = new Float64Array(n + 1)
  const site = new Int32Array(n),
    outSite = new Int32Array(n),
    v = new Int32Array(n)
  const colD = new Float64Array(w * h)
  const colSite = new Int32Array(w * h)
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) {
      f[y] = m.data[y * w + x] ? 0 : INF
      site[y] = y * w + x
    }
    edt1d(f, site, h, d, outSite, v, z)
    for (let y = 0; y < h; y++) {
      colD[y * w + x] = d[y]
      colSite[y * w + x] = outSite[y]
    }
  }
  const dist = new Float32Array(w * h)
  const nearest = new Int32Array(w * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      f[x] = colD[y * w + x]
      site[x] = colSite[y * w + x]
    }
    edt1d(f, site, w, d, outSite, v, z)
    for (let x = 0; x < w; x++) {
      dist[y * w + x] = d[x] >= INF ? Infinity : Math.sqrt(d[x])
      nearest[y * w + x] = outSite[x]
    }
  }
  return { dist, nearest }
}
