import { expect, test } from 'vitest'
import {
  alignmentLabel,
  ALIGN_LENGTHS_IN,
  solveAlignment,
  type AlignReading
} from '../../src/core/printer/alignTarget'
import {
  DEFAULT_CALIBRATION,
  IDENTITY_CALIBRATION,
  physicalFromCommanded,
  toCommanded,
  type CutCalibration
} from '../../src/core/printer/calibration'
import { EDGE_MIN_MM, PRINTABLE_WIDTH_MM } from '../../src/core/printer/device'
import { labelCutPaths } from '../../src/core/render/labelPdf'
import { inToMm } from '../../src/core/units'

test('three labels of 2, 4 and 6 in, each with circles 1, 2, 3 cut on the printed edge', () => {
  expect(ALIGN_LENGTHS_IN).toEqual([2, 4, 6])
  for (const L of ALIGN_LENGTHS_IN) {
    const t = alignmentLabel(L)
    expect(t.label.lengthMm).toBeCloseTo(inToMm(L), 9)
    expect(t.circles.map((c) => c.id)).toEqual([1, 2, 3])
    const paths = labelCutPaths(t.label, t.stickers)
    expect(paths).toHaveLength(3)
    paths.forEach((p, i) => {
      const c = t.circles[i]
      for (const q of p) expect(Math.hypot(q.x - c.cxMm, q.y - c.cyMm)).toBeCloseTo(c.rMm, 6)
    })
    // everything printed stays on the page, inside the edge band
    for (const p of t.label.placed) {
      expect(p.xMm).toBeGreaterThanOrEqual(EDGE_MIN_MM)
      expect(p.xMm + p.wMm).toBeLessThanOrEqual(PRINTABLE_WIDTH_MM - EDGE_MIN_MM)
      expect(p.yMm).toBeGreaterThanOrEqual(EDGE_MIN_MM)
      expect(p.yMm + p.hMm).toBeLessThanOrEqual(t.label.lengthMm - EDGE_MIN_MM)
    }
  }
})

test('circle 3 sits 1 in above the label end; circles 1 and 2 near the top corners', () => {
  const t = alignmentLabel(6)
  const [c1, c2, c3] = t.circles
  expect(c1.cyMm).toBeCloseTo(c2.cyMm, 9)
  expect(c1.cxMm).toBeLessThan(c3.cxMm)
  expect(c3.cxMm).toBeLessThan(c2.cxMm)
  expect(c3.cyMm).toBeCloseTo(inToMm(6) - 25.4, 6)
})

/** Readings a person would take off the scales if the printer behaved like `truth` while we cut with `current`. */
function simulate(truth: CutCalibration, current: CutCalibration): AlignReading[] {
  return ALIGN_LENGTHS_IN.flatMap((L) => {
    const t = alignmentLabel(L)
    return t.circles.map((c) => {
      const top = { x: c.cxMm, y: c.cyMm - c.rMm },
        left = { x: c.cxMm - c.rMm, y: c.cyMm }
      const landTop = physicalFromCommanded(
        toCommanded(top, current, t.label.lengthMm),
        truth,
        t.label.lengthMm
      )
      const landLeft = physicalFromCommanded(
        toCommanded(left, current, t.label.lengthMm),
        truth,
        t.label.lengthMm
      )
      return { lengthIn: L, id: c.id, topMm: landTop.y - top.y, leftMm: landLeft.x - left.x }
    })
  })
}

/** Largest disagreement between two models over a grid of page points and label lengths. */
function maxDiff(a: CutCalibration, b: CutCalibration): number {
  let worst = 0
  for (const L of [50.8, 101.6, 152.4, 304.8])
    for (const x of [5, 50, 100])
      for (const y of [5, L / 2, L - 5]) {
        const pa = physicalFromCommanded({ x, y }, a, L),
          pb = physicalFromCommanded({ x, y }, b, L)
        worst = Math.max(worst, Math.abs(pa.x - pb.x), Math.abs(pa.y - pb.y))
      }
  return worst
}

test('solving recovers how the printer really cuts, including where the stretch pivots', () => {
  const truth: CutCalibration = {
    offsetXmm: -0.4,
    scaleX: 1.004,
    offsetYmm: 0,
    scaleY: 1.021,
    anchorYmm: 30
  }
  const solved = solveAlignment(DEFAULT_CALIBRATION, simulate(truth, DEFAULT_CALIBRATION))
  expect(maxDiff(solved, truth)).toBeLessThan(0.05)
})

test('starting from no correction works too', () => {
  const truth: CutCalibration = { ...DEFAULT_CALIBRATION }
  expect(
    maxDiff(solveAlignment(IDENTITY_CALIBRATION, simulate(truth, IDENTITY_CALIBRATION)), truth)
  ).toBeLessThan(0.05)
})

test('all-zero readings keep the current behavior', () => {
  const zero = simulate(DEFAULT_CALIBRATION, DEFAULT_CALIBRATION)
  for (const r of zero) {
    expect(Math.abs(r.topMm)).toBeLessThan(1e-9)
    expect(Math.abs(r.leftMm)).toBeLessThan(1e-9)
  }
  expect(maxDiff(solveAlignment(DEFAULT_CALIBRATION, zero), DEFAULT_CALIBRATION)).toBeLessThan(0.01)
})

test('a single constant shift becomes an offset', () => {
  const readings = simulate(DEFAULT_CALIBRATION, DEFAULT_CALIBRATION).map((r) => ({
    ...r,
    topMm: 0.5,
    leftMm: -0.25
  }))
  const solved = solveAlignment(DEFAULT_CALIBRATION, readings)
  const p = { x: 40, y: 60 }
  const before = physicalFromCommanded(
    toCommanded(p, DEFAULT_CALIBRATION, 101.6),
    DEFAULT_CALIBRATION,
    101.6
  )
  // the printer was cutting 0.5 mm low and 0.25 mm left; with the solved calibration, it lands on target
  const truthLike = {
    ...DEFAULT_CALIBRATION,
    offsetYmm: 0.5,
    offsetXmm: DEFAULT_CALIBRATION.offsetXmm - 0.25
  }
  const after = physicalFromCommanded(toCommanded(p, solved, 101.6), truthLike, 101.6)
  expect(Math.abs(after.y - p.y)).toBeLessThan(0.02)
  expect(Math.abs(after.x - p.x)).toBeLessThan(0.02)
  expect(before.y).toBeCloseTo(p.y, 9)
})
