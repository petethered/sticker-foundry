import type { Pt } from '../types'

/**
 * Where the knife physically lands for a commanded position, on a label `L` mm long (page mm):
 *   x = offsetX + scaleX × cmdX
 *   y = offsetY + scaleY × cmdY − (scaleY − 1) × (L − anchorY)
 * Along the feed the cut runs `scaleY` long relative to the print, pivoting at `anchorY` mm
 * before the label's end (ring tests at 2, 4 and 8 in, 2026-11-30: the error grows with distance
 * from the end, not from the start).
 */
export interface CutCalibration {
  offsetXmm: number
  scaleX: number
  offsetYmm: number
  scaleY: number
  /** Distance from the label's end where the along-feed stretch has no effect. */
  anchorYmm: number
}

/**
 * Gloss paper on the reference printer, fitted to the ring tests at 2, 4 and 8 in (2026-11-30).
 * Y: 1.8% stretch pivoting 18.8 mm before the label's end (splits the 4 in and 8 in readings;
 * squares near the end stay centered). X: −0.32 mm with 0.36% stretch (−0.25 mm at the left
 * square, 0 at the right one).
 */
export const DEFAULT_CALIBRATION: CutCalibration = {
  offsetXmm: -0.32,
  scaleX: 1.0036,
  offsetYmm: 0,
  scaleY: 1.018,
  anchorYmm: 18.8
}

export const IDENTITY_CALIBRATION: CutCalibration = {
  offsetXmm: 0,
  scaleX: 1,
  offsetYmm: 0,
  scaleY: 1,
  anchorYmm: 18.8
}

/** The along-feed offset in effect on a label `lengthMm` long. */
export const effectiveOffsetY = (cal: CutCalibration, lengthMm: number): number =>
  cal.offsetYmm - (cal.scaleY - 1) * (lengthMm - cal.anchorYmm)

/** Where the knife lands when commanded to `cmd` on a label `lengthMm` long. */
export function physicalFromCommanded(cmd: Pt, cal: CutCalibration, lengthMm: number): Pt {
  return {
    x: cal.offsetXmm + cal.scaleX * cmd.x,
    y: effectiveOffsetY(cal, lengthMm) + cal.scaleY * cmd.y
  }
}

/** Where to command the knife so it physically lands on `target`, on a label `lengthMm` long. */
export function toCommanded(target: Pt, cal: CutCalibration, lengthMm: number): Pt {
  return {
    x: (target.x - cal.offsetXmm) / cal.scaleX,
    y: (target.y - effectiveOffsetY(cal, lengthMm)) / cal.scaleY
  }
}
