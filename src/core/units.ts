/** Unit conversions. Cut units are the printer's HP-GL units: 1/1000 inch. */
export const MM_PER_IN = 25.4
export const PT_PER_IN = 72
export const CUT_PER_IN = 1000

export const mmToIn = (mm: number): number => mm / MM_PER_IN
export const inToMm = (inch: number): number => inch * MM_PER_IN
export const mmToPt = (mm: number): number => (mm / MM_PER_IN) * PT_PER_IN
/** Millimetres to cut units (1/1000 in), unrounded. */
export const mmToCut = (mm: number): number => (mm / MM_PER_IN) * CUT_PER_IN
