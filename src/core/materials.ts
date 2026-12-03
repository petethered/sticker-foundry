import { DEFAULT_CALIBRATION, type CutCalibration } from './printer/calibration'
import { DEFAULT_CUT, type CutParams } from './printer/cutjob'
import type { ColorMatching } from './printer/device'

export interface Material {
  id: string
  name: string
  ink: 'dye' | 'pigment'
  /** Driver PPD ColorMatching value. */
  colorMatching: ColorMatching
  quality: 1 | 2 | 3 | 4
  /** Driver saturation, 60-100. */
  saturation: number
  cut: CutParams
  calibration: CutCalibration
  /** True once the calibration was measured (with the alignment tool, or the built-in gloss paper default). */
  calibrated: boolean
  builtIn: boolean
}

/** The material whose calibration was measured on the reference printer (docs/PROTOCOL.md, Calibration). */
export const MEASURED_MATERIAL_ID = 'gloss-paper-dye'

/** One built-in material per ICC profile the driver ships (11): four stocks for both inks, plus three dye-only Ultra stocks. */
const STOCKS = [
  { key: 'gloss-paper', name: 'Gloss paper', profile: 'GlossPaper', inks: ['dye', 'pigment'] },
  { key: 'gloss-poly', name: 'Gloss polyester', profile: 'GlossPoly', inks: ['dye', 'pigment'] },
  { key: 'matte-bopp', name: 'Matte BOPP', profile: 'MatteBOPP', inks: ['dye', 'pigment'] },
  {
    key: 'premium-gloss',
    name: 'Premium gloss',
    profile: 'GlossPremium',
    inks: ['dye', 'pigment']
  },
  {
    key: 'ultra-gloss-paper',
    name: 'Ultra gloss paper',
    profile: 'UltraGlossPaper',
    inks: ['dye']
  },
  {
    key: 'ultra-gloss-poly',
    name: 'Ultra gloss polyester',
    profile: 'UltraGlossPoly',
    inks: ['dye']
  },
  { key: 'ultra-matte-bopp', name: 'Ultra matte BOPP', profile: 'UltraMatteBOPP', inks: ['dye'] }
] as const

/**
 * Built-in materials. All start at DEFAULT_CALIBRATION; only gloss-paper-dye was actually
 * measured, so the others are marked uncalibrated until the alignment wizard runs on them.
 */
export const PRESETS: Material[] = (['dye', 'pigment'] as const).flatMap((ink) =>
  STOCKS.filter((s) => (s.inks as readonly string[]).includes(ink)).map((s) => {
    const id = `${s.key}-${ink}`
    return {
      id,
      name: `${s.name} (${ink})`,
      ink,
      colorMatching: `ICC${ink === 'dye' ? 'Dye' : 'Pigment'}${s.profile}` as ColorMatching,
      quality: 2 as const,
      saturation: 85,
      cut: { ...DEFAULT_CUT },
      calibration: { ...DEFAULT_CALIBRATION },
      calibrated: id === MEASURED_MATERIAL_ID,
      builtIn: true
    }
  })
)

/** True when a material's calibration was never measured. */
export function isUncalibrated(m: Material): boolean {
  return !m.calibrated
}

const shortId = (): string => Math.random().toString(36).slice(2, 8)

/** A user-owned copy (built-ins are read-only): fresh id, name with `suffix`, same settings and calibration status. */
export function copyMaterial(m: Material, suffix: string): Material {
  return {
    ...structuredClone(m),
    id: `${m.id.replace(/-[a-z0-9]{6}$/, '')}-${shortId()}`,
    name: `${m.name} ${suffix}`.replace(/ ,/g, ','),
    builtIn: false
  }
}
