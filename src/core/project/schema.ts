import { z } from 'zod'
import { DEFAULT_PAGE } from '../layout/pack'
import { DEFAULT_SHEET } from '../layout/sheet'
import { PRESETS } from '../materials'
import {
  CAL_OFFSET_MAX_MM,
  CAL_SCALE_MAX,
  CAL_SCALE_MIN,
  COLOR_MATCHING,
  CUT_PARAM_MAX,
  CUT_PARAM_MIN,
  MAX_LENGTH_MM,
  MIN_LENGTH_MM
} from '../printer/device'

export const PROJECT_VERSION = 1

export class ProjectError extends Error {
  readonly code: 'newer-version' | 'invalid' | 'corrupt' | 'missing-image'
  constructor(code: ProjectError['code'], message: string) {
    super(message)
    this.name = 'ProjectError'
    this.code = code
  }
}

const lengthMm = z.number().min(MIN_LENGTH_MM).max(MAX_LENGTH_MM)
const cutParam = z.number().int().min(CUT_PARAM_MIN).max(CUT_PARAM_MAX)
const calScale = z.number().min(CAL_SCALE_MIN).max(CAL_SCALE_MAX)
const calOffset = z.number().min(-CAL_OFFSET_MAX_MM).max(CAL_OFFSET_MAX_MM)
const rgb = z.tuple([z.number(), z.number(), z.number()])
const rimFill = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('white') }),
  z.object({ kind: z.literal('color'), rgb }),
  z.object({ kind: z.literal('extend') })
])
const stickerSettingsObject = z.object({
  heightMm: z.number().positive(),
  alphaThreshold: z.number(),
  speckMinAreaMm2: z.number(),
  fillHoles: z.boolean(),
  background: z.enum(['auto', 'on', 'off']),
  bgTolerance: z.number(),
  peel: z.enum(['auto', 'off']),
  haloPx: z.number(),
  pieces: z.enum(['join', 'separate']),
  // projects saved before this setting existed keep every piece; new stickers default to true
  dropTinyPieces: z.boolean().default(false),
  shape: z.enum(['trace', 'circle', 'roundrect', 'square']),
  rimMm: z.number(),
  rimFill,
  bleedMm: z.number(),
  smoothing: z.number(),
  corners: z.enum(['rounded', 'sharp']),
  // projects saved before this setting existed are unturned
  rotationDeg: z.number().default(0),
  turnLocked: z.boolean()
})
/** Projects saved before the turn lock existed: a sticker the user had turned keeps its turn. */
const stickerSettings = z.preprocess(
  (v) =>
    v && typeof v === 'object' && !('turnLocked' in v)
      ? { ...v, turnLocked: Boolean((v as { rotationDeg?: number }).rotationDeg) }
      : v,
  stickerSettingsObject
)
const pageSpec = z.object({
  printableWidthMm: z.number(),
  maxLengthMm: z.number(),
  edgeMm: z.number(),
  gapMm: z.number(),
  length: z.discriminatedUnion('mode', [
    z.object({ mode: z.literal('auto') }),
    z.object({ mode: z.literal('fixed'), mm: lengthMm })
  ])
})
const sheetSettings = z.object({
  lengthMm,
  // projects saved before grids existed are packed
  style: z.enum(['auto', 'grid-2', 'grid-3']).default('auto'),
  sizing: z.enum(['auto', 'fixed']),
  minSizeMm: z.number(),
  allowRotate: z.boolean(),
  repeatToFill: z.boolean()
})
export const materialSchema = z.object({
  id: z.string(),
  name: z.string(),
  ink: z.enum(['dye', 'pigment']),
  colorMatching: z.enum(COLOR_MATCHING),
  quality: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  saturation: z.number().int().min(60).max(100),
  cut: z.object({ force: cutParam, speed: cutParam, upSpeed: cutParam }),
  calibration: z.object({
    offsetXmm: calOffset,
    scaleX: calScale,
    offsetYmm: calOffset,
    scaleY: calScale,
    anchorYmm: z.number().min(0).max(MAX_LENGTH_MM).default(18.8)
  }),
  calibrated: z.boolean().default(false),
  builtIn: z.boolean()
})
const pin = z.object({
  label: z.number().int().min(0),
  xMm: z.number(),
  yMm: z.number(),
  rotation: z.union([z.literal(0), z.literal(90)])
})

export const projectSchema = z.object({
  version: z.literal(PROJECT_VERSION),
  page: pageSpec,
  layoutMode: z.enum(['free', 'sheet']),
  sheet: sheetSettings,
  materialId: z.string(),
  colorMode: z.enum(['material', 'BestForPhotos', 'BestForGraphics', 'LinearTable']),
  copies: z.number().int().min(1),
  mode: z.enum(['print+cut', 'print', 'cut']),
  setRepeats: z.number().int().min(1),
  stickers: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      image: z.string(),
      settings: stickerSettings,
      qty: z.number().int().min(0)
    })
  ),
  pins: z.record(z.string(), pin),
  /** Snapshot of user materials this project uses, so it opens with them on another Mac. */
  userMaterials: z.array(materialSchema),
  /** An image printed across every label behind the stickers (`image` is its path in the project, PNG or JPEG). */
  background: z.object({ image: z.string(), name: z.string() }).nullable().default(null)
})

export type Project = z.infer<typeof projectSchema>

export function newProject(): Project {
  return {
    version: PROJECT_VERSION,
    page: structuredClone(DEFAULT_PAGE),
    layoutMode: 'free',
    sheet: { ...DEFAULT_SHEET },
    materialId: PRESETS[0].id,
    colorMode: 'BestForPhotos',
    copies: 1,
    mode: 'print+cut',
    setRepeats: 1,
    stickers: [],
    pins: {},
    userMaterials: [],
    background: null
  }
}

/** Validates a parsed project.json, upgrading older schema versions. */
export function migrate(raw: unknown): Project {
  if (typeof raw !== 'object' || raw === null)
    throw new ProjectError('invalid', 'The project file has no project data.')
  const version = (raw as { version?: unknown }).version
  if (typeof version !== 'number')
    throw new ProjectError('invalid', 'The project file has no schema version.')
  if (version > PROJECT_VERSION)
    throw new ProjectError(
      'newer-version',
      `This project was saved by a newer Sticker Foundry (schema ${version}; this app reads up to ${PROJECT_VERSION}).`
    )
  // Version 1 is the first schema; later versions add upgrade steps here, oldest first.
  const parsed = projectSchema.safeParse(raw)
  if (!parsed.success) {
    const first = parsed.error.issues[0]
    throw new ProjectError(
      'invalid',
      `The project file is invalid at ${first.path.join('.') || '(root)'}: ${first.message}`
    )
  }
  return parsed.data
}
