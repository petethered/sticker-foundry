import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { copyMaterial, PRESETS } from '../../src/core/materials'
import { MaterialLibrary } from '../../src/main/materials'

const dir = (): string => mkdtempSync(join(tmpdir(), 'materials-'))

test('saved materials persist across app runs, newest edit wins', () => {
  const d = dir()
  const lib = new MaterialLibrary(d)
  const m = {
    ...copyMaterial(PRESETS[0], ', aligned'),
    calibration: { offsetXmm: 0.2, scaleX: 1, offsetYmm: -0.1, scaleY: 1.012, anchorYmm: 20 }
  }
  lib.save(m)
  lib.save({ ...m, name: 'My gloss' })
  expect(new MaterialLibrary(d).list()).toEqual([{ ...m, name: 'My gloss' }])
})

test('built-in materials are never stored', () => {
  const lib = new MaterialLibrary(dir())
  expect(() => lib.save(PRESETS[0])).toThrow(/built-in/i)
})

test('a damaged or invalid library file keeps only the valid entries', () => {
  const d = dir()
  const good = copyMaterial(PRESETS[1], 'copy')
  writeFileSync(
    join(d, 'materials.json'),
    JSON.stringify([
      good,
      { ...good, id: 'x', cut: { force: 999, speed: 20, upSpeed: 20 } },
      'junk'
    ])
  )
  expect(new MaterialLibrary(d).list()).toEqual([good])
  writeFileSync(join(d, 'materials.json'), '{nope')
  expect(new MaterialLibrary(d).list()).toEqual([])
})
