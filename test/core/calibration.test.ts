import { expect, test } from 'vitest'
import {
  DEFAULT_CALIBRATION,
  physicalFromCommanded,
  toCommanded
} from '../../src/core/printer/calibration'

/**
 * Uncorrected errors (knife position minus print, mm) measured with the ring targets on
 * 2026-11-30: two runs without correction, then 2 in / 8 in runs with the first model applied
 * (whose residual is added back). Readings are from phone photos, about ±0.25 mm.
 */
const MEASURED_Y = [
  { L: 50.8, y: 19.05, err: -0.25 }, // 2 in, A/B
  { L: 101.6, y: 19.05, err: -1.0 }, // 4 in, A/B (also the first ruler test)
  { L: 203.2, y: 19.05, err: -3.3 }, // 8 in, A/B: −2.6 corrected away, still ~0.75 high
  { L: 50.8, y: 31.75, err: 0 }, // C squares: centered at every length
  { L: 101.6, y: 82.55, err: 0 },
  { L: 203.2, y: 184.15, err: 0 }
]
const MEASURED_X = [
  { x: 19.05, err: -0.25 }, // A: cut left of the print
  { x: 88.9, err: 0 } // B: on the print (a red sliver appeared once 0.25 mm was corrected)
]

test('the default model matches every ring-test measurement within 0.4 mm', () => {
  for (const m of MEASURED_Y) {
    const err = physicalFromCommanded({ x: 0, y: m.y }, DEFAULT_CALIBRATION, m.L).y - m.y
    expect(
      Math.abs(err - m.err),
      `L ${m.L} y ${m.y}: model ${err.toFixed(2)} vs measured ${m.err}`
    ).toBeLessThan(0.4)
  }
  for (const m of MEASURED_X) {
    const err = physicalFromCommanded({ x: m.x, y: 0 }, DEFAULT_CALIBRATION, 101.6).x - m.x
    expect(Math.abs(err - m.err), `x ${m.x}`).toBeLessThan(0.1)
  }
})

test('toCommanded and physicalFromCommanded are inverses at any label length', () => {
  for (const L of [12.7, 32.26, 101.6, 304.8]) {
    const p = { x: 33.3, y: 7.7 }
    const q = physicalFromCommanded(toCommanded(p, DEFAULT_CALIBRATION, L), DEFAULT_CALIBRATION, L)
    expect(q.x).toBeCloseTo(p.x, 9)
    expect(q.y).toBeCloseTo(p.y, 9)
  }
})
