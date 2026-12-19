import { strToU8, zipSync } from 'fflate'
import { expect, test } from 'vitest'
import { DEFAULT_PAGE } from '../../src/core/layout/pack'
import { DEFAULT_SHEET } from '../../src/core/layout/sheet'
import { copyMaterial, isUncalibrated, PRESETS } from '../../src/core/materials'
import { loadProject, saveProject } from '../../src/core/project/archive'
import { migrate, newProject, ProjectError, type Project } from '../../src/core/project/schema'
import { DEFAULT_SETTINGS } from '../../src/core/sticker'

const sample = (): Project => ({
  ...newProject(),
  layoutMode: 'sheet',
  sheet: { ...DEFAULT_SHEET, lengthMm: 304.8, repeatToFill: true },
  page: { ...DEFAULT_PAGE, length: { mode: 'fixed', mm: 101.6 } },
  copies: 3,
  stickers: [
    {
      id: 'a',
      name: 'cat.png',
      image: 'images/a.png',
      settings: { ...DEFAULT_SETTINGS, rimFill: { kind: 'color', rgb: [1, 2, 3] } },
      qty: 2
    },
    { id: 'b', name: 'dog.png', image: 'images/b.png', settings: DEFAULT_SETTINGS, qty: 1 }
  ],
  pins: { 'a#0.0': { label: 0, xMm: 10, yMm: 12, rotation: 90 } },
  userMaterials: [{ ...PRESETS[0], id: 'mine', name: 'My gloss', builtIn: false }]
})
const images = () =>
  new Map([
    ['images/a.png', new Uint8Array([137, 80, 78, 71, 1, 2, 3])],
    ['images/b.png', new Uint8Array([137, 80, 78, 71, 9])]
  ])

const code = (fn: () => unknown): string => {
  try {
    fn()
  } catch (e) {
    if (e instanceof ProjectError) return e.code
    throw e
  }
  return 'no error'
}

test('save then load round-trips the project and images', () => {
  const p = sample()
  const out = loadProject(saveProject(p, images()))
  expect(out.project).toEqual(p)
  expect(out.images).toEqual(images())
})

test('a sheet background round-trips with its image, and older projects have none', () => {
  const p = { ...sample(), background: { image: 'images/background-x.jpg', name: 'glitter.jpg' } }
  const imgs = images().set('images/background-x.jpg', new Uint8Array([255, 216, 255]))
  const back = loadProject(saveProject(p, imgs))
  expect(back.project.background).toEqual(p.background)
  expect(back.images.get('images/background-x.jpg')).toEqual(new Uint8Array([255, 216, 255]))
  const old: Record<string, unknown> = { ...sample() }
  delete old.background
  expect(migrate(old).background).toBeNull()
})

test('a missing image entry is reported by name (Review Focus 5)', () => {
  const zip = zipSync({
    'project.json': strToU8(JSON.stringify(sample())),
    'images/a.png': new Uint8Array([1])
  })
  expect(code(() => loadProject(zip))).toBe('missing-image')
  expect(() => loadProject(zip)).toThrow(/images\/b\.png/)
})

test('random bytes are a corrupt project (Review Focus 5)', () => {
  expect(code(() => loadProject(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9])))).toBe('corrupt')
})

test('a newer schema version is refused (Review Focus 5)', () => {
  expect(code(() => migrate({ ...sample(), version: 2 }))).toBe('newer-version')
})

test('invalid content is reported as invalid', () => {
  expect(code(() => migrate({ version: 1, stickers: 'nope' }))).toBe('invalid')
})

test('presets: one material per driver ICC profile (11), all built in, gloss paper dye first and calibrated', () => {
  expect(PRESETS).toHaveLength(11)
  expect(PRESETS[0]).toMatchObject({
    id: 'gloss-paper-dye',
    colorMatching: 'ICCDyeGlossPaper',
    quality: 2,
    saturation: 85,
    builtIn: true,
    calibrated: true
  })
  expect(new Set(PRESETS.map((m) => m.colorMatching)).size).toBe(11)
  expect(PRESETS.filter((m) => m.calibrated)).toHaveLength(1)
})

test('new projects default to Vivid Photos, the old driver default', () => {
  expect(newProject().colorMode).toBe('BestForPhotos')
})

test('a copy of a material keeps its calibration status and gets a fresh id', () => {
  const copy = copyMaterial(PRESETS[0], 'copy')
  expect(copy).toMatchObject({
    name: 'Gloss paper (dye) copy',
    builtIn: false,
    calibrated: true,
    calibration: PRESETS[0].calibration
  })
  expect(copy.id).not.toBe(PRESETS[0].id)
  expect(isUncalibrated(copy)).toBe(false)
  expect(isUncalibrated(PRESETS[1])).toBe(true)
  expect(isUncalibrated({ ...PRESETS[1], calibrated: true })).toBe(false)
})

test('device values in a project file are validated (Review: malformed jobs)', () => {
  const bad = (patch: (p: Project) => void): string => {
    const p = structuredClone(sample())
    patch(p)
    return code(() => migrate(p))
  }
  expect(bad((p) => (p.userMaterials[0].colorMatching = 'ICCDyeGlossPaper raw' as never))).toBe(
    'invalid'
  )
  expect(bad((p) => (p.userMaterials[0].cut.force = 600))).toBe('invalid')
  expect(bad((p) => (p.userMaterials[0].cut.force = 10.5))).toBe('invalid')
  expect(bad((p) => (p.userMaterials[0].calibration.scaleY = 0))).toBe('invalid')
  expect(bad((p) => (p.page.length = { mode: 'fixed', mm: 400 }))).toBe('invalid')
  expect(bad((p) => (p.sheet.lengthMm = 5))).toBe('invalid')
})

test('stickers saved before rotation existed open unturned', () => {
  const old = structuredClone(sample()) as unknown as {
    stickers: { settings: Record<string, unknown> }[]
  }
  for (const s of old.stickers) delete s.settings.rotationDeg
  expect(migrate(old).stickers.map((s) => s.settings.rotationDeg)).toEqual([0, 0])
})

test('older projects lock the turn of stickers already turned, and older sheets open in Auto layout', () => {
  const old = structuredClone(sample()) as unknown as {
    sheet: Record<string, unknown>
    stickers: { settings: Record<string, unknown> }[]
  }
  delete old.sheet.style
  old.stickers[0].settings.rotationDeg = -90
  for (const s of old.stickers) delete s.settings.turnLocked
  const p = migrate(old)
  expect(p.stickers.map((s) => s.settings.turnLocked)).toEqual([true, false])
  expect(p.sheet.style).toBe('auto')
})
