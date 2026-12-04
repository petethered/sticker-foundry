import type { Path } from '../types'
import {
  CAL_OFFSET_MAX_MM,
  CAL_SCALE_MAX,
  CAL_SCALE_MIN,
  CUT_PARAM_MAX,
  CUT_PARAM_MIN,
  EDGE_MIN_MM,
  MAX_LENGTH_MM,
  MIN_LENGTH_MM,
  PRINTABLE_WIDTH_MM
} from './device'
import { IDENTITY_CALIBRATION, toCommanded, type CutCalibration } from './calibration'
import { mmToCut, mmToIn } from '../units'

/** Knife settings sent as HP-GL: US (up speed), VS (speed), !FS (force). */
export interface CutParams {
  force: number
  speed: number
  upSpeed: number
}

/** The only knife settings seen in the vendor software's jobs (docs/PROTOCOL.md). */
export const DEFAULT_CUT: CutParams = { force: 10, speed: 20, upSpeed: 20 }

/** Which knife settings differ from the observed ones, so the user can be warned. */
export function untestedKnife(p: CutParams): (keyof CutParams)[] {
  return (Object.keys(DEFAULT_CUT) as (keyof CutParams)[]).filter((k) => p[k] !== DEFAULT_CUT[k])
}

/** Knife travel past the start point along the first segment, in cut units. */
export const OVERCUT_UNITS = 20

/**
 * The 16-byte ESC* job header: 1B 2A 12 0C, job kind, page length and width
 * (big-endian, 1/100 in), six zero bytes, then the sum of the first 15 bytes mod 256.
 */
export function jobHeader(kind: 0x01 | 0x40, lengthIn: number, widthIn: number): Uint8Array {
  const h = new Uint8Array(16)
  h.set([0x1b, 0x2a, 0x12, 0x0c, kind])
  const len = Math.round(lengthIn * 100)
  const wid = Math.round(widthIn * 100)
  h[5] = len >> 8
  h[6] = len & 0xff
  h[7] = wid >> 8
  h[8] = wid & 0xff
  let sum = 0
  for (let i = 0; i < 15; i++) sum += h[i]
  h[15] = sum & 0xff
  return h
}

/**
 * Encodes a raw cut job. `paths` are where the knife should land, in page millimetres from the
 * page's top-left. They are checked against the page edges (throws when a point is closer than
 * EDGE_MIN_MM), then converted to commanded positions with `cal`.
 * This is the last gate before the device: knife settings, calibration, page size and every
 * commanded coordinate are checked, and anything outside the known-good ranges throws.
 */
export function buildCutJob(
  paths: Path[],
  page: { lengthMm: number; widthMm: number },
  params: CutParams,
  cal: CutCalibration = IDENTITY_CALIBRATION
): Uint8Array {
  for (const [name, v] of [
    ['force', params.force],
    ['speed', params.speed],
    ['up speed', params.upSpeed]
  ] as const)
    if (!Number.isInteger(v) || v < CUT_PARAM_MIN || v > CUT_PARAM_MAX)
      throw new Error(
        `Knife ${name} ${v} is outside ${CUT_PARAM_MIN}-${CUT_PARAM_MAX} (whole numbers only)`
      )
  for (const [name, v] of [
    ['X stretch', cal.scaleX],
    ['Y stretch', cal.scaleY]
  ] as const)
    if (!(v >= CAL_SCALE_MIN && v <= CAL_SCALE_MAX))
      throw new Error(`Cut calibration ${name} ${v} is outside ${CAL_SCALE_MIN}-${CAL_SCALE_MAX}`)
  for (const [name, v] of [
    ['X offset', cal.offsetXmm],
    ['Y offset', cal.offsetYmm]
  ] as const)
    if (!(Math.abs(v) <= CAL_OFFSET_MAX_MM))
      throw new Error(`Cut calibration ${name} ${v} mm is beyond ±${CAL_OFFSET_MAX_MM} mm`)
  if (!(page.lengthMm >= MIN_LENGTH_MM && page.lengthMm <= MAX_LENGTH_MM))
    throw new Error(
      `Page length ${page.lengthMm} mm is outside ${MIN_LENGTH_MM}-${MAX_LENGTH_MM} mm`
    )
  if (!(page.widthMm > 0 && page.widthMm <= PRINTABLE_WIDTH_MM))
    throw new Error(`Page width ${page.widthMm} mm is wider than ${PRINTABLE_WIDTH_MM} mm`)
  for (const path of paths) {
    for (const p of path) {
      const inside =
        p.x >= EDGE_MIN_MM &&
        p.x <= page.widthMm - EDGE_MIN_MM &&
        p.y >= EDGE_MIN_MM &&
        p.y <= page.lengthMm - EDGE_MIN_MM
      if (!inside) {
        throw new Error(
          `Cut point (${p.x.toFixed(2)}, ${p.y.toFixed(2)}) mm is closer than ${EDGE_MIN_MM} mm to a page edge`
        )
      }
    }
  }
  const setup = `US${params.upSpeed};VS${params.speed};!FS${params.force};`
  let hp = 'IN;SP1;' + setup
  paths.forEach((path, i) => {
    if (path.length < 2) return
    const pts = path.map((target) => {
      const p = toCommanded(target, cal, page.lengthMm)
      if (p.x < 0 || p.y < 0 || p.x > page.widthMm || p.y > page.lengthMm)
        throw new Error(
          `Calibration moves the cut at (${target.x.toFixed(2)}, ${target.y.toFixed(2)}) mm off the page`
        )
      return { x: Math.round(mmToCut(p.x)), y: Math.round(mmToCut(p.y)) }
    })
    const [first, second] = pts
    const dx = second.x - first.x
    const dy = second.y - first.y
    const len = Math.hypot(dx, dy) || 1
    const over = {
      x: Math.round(first.x + (dx / len) * OVERCUT_UNITS),
      y: Math.round(first.y + (dy / len) * OVERCUT_UNITS)
    }
    hp += (i === 0 ? '' : 'SP1;') + setup + `PU${first.x},${first.y};`
    for (const p of [...pts.slice(1), first, over]) hp += `PD${p.x},${p.y};`
  })
  hp += 'PU0,0;EX;'
  const body = new TextEncoder().encode(hp)
  const job = new Uint8Array(16 + body.length)
  job.set(jobHeader(0x40, mmToIn(page.lengthMm), mmToIn(page.widthMm)))
  job.set(body, 16)
  return job
}
