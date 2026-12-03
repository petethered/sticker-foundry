/** iColor 250 / Primera LX610 limits and option values (see docs/PROTOCOL.md). */
import { MM_PER_IN, mmToPt } from '../units'

/** Printable width (4.25 in). Wider pages are rejected by the printer as "Print out of bounds". */
export const PRINTABLE_WIDTH_MM = 107.95
/** The PDF page width for that printable width (306 pt). */
export const PAGE_WIDTH_PT = mmToPt(PRINTABLE_WIDTH_MM)
/** Page (label) length limits: 0.5-12 in. */
export const MIN_LENGTH_MM = 12.7
export const MAX_LENGTH_MM = 304.8
/** Cuts closer than this to any page edge are refused (Seagull LX610 guidance, 0.05 in). */
export const EDGE_MIN_MM = 1.27
/** Roll feed before the cutoff: a page of length L uses L + 9.5 mm of stock. */
export const FEED_MM = 9.5

/** Job headers carry lengths in 1/100 in; page lengths are rounded up to that so the PDF and cut job agree. */
export function roundLengthMm(mm: number): number {
  return (Math.ceil(Math.round((mm / MM_PER_IN) * 1e6) / 1e4) / 100) * MM_PER_IN
}

/** The driver's ColorMatching values (PPD). Anything else is refused before it reaches lp. */
export const COLOR_MATCHING = [
  'LinearTable',
  'BestForGraphics',
  'BestForPhotos',
  'ICCDyeGlossPaper',
  'ICCDyeGlossPoly',
  'ICCDyeMatteBOPP',
  'ICCDyeGlossPremium',
  'ICCDyeUltraGlossPaper',
  'ICCDyeUltraGlossPoly',
  'ICCDyeUltraMatteBOPP',
  'ICCPigmentGlossPaper',
  'ICCPigmentGlossPoly',
  'ICCPigmentMatteBOPP',
  'ICCPigmentGlossPremium'
] as const
export type ColorMatching = (typeof COLOR_MATCHING)[number]

/** Accepted knife settings: whole numbers in this range (captured jobs all used US20 VS20 !FS10). */
export const CUT_PARAM_MIN = 1
export const CUT_PARAM_MAX = 60
/** Accepted calibration: stretch within ±5%, offsets within ±5 mm. */
export const CAL_SCALE_MIN = 0.95
export const CAL_SCALE_MAX = 1.05
export const CAL_OFFSET_MAX_MM = 5
