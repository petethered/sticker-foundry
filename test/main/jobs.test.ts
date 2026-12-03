import { expect, test } from 'vitest'
import type { Placed } from '../../src/core/layout/pack'
import { PRESETS } from '../../src/core/materials'
import { toCommanded } from '../../src/core/printer/calibration'
import type { BuiltSticker } from '../../src/core/sticker'
import { sendLabels } from '../../src/main/jobs'
import { fakeSticker } from '../fixtures'

const s = fakeSticker(10, 10)
s.cutPaths = [
  [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 10, y: 10 },
    { x: 0, y: 10 }
  ]
]
const stickers = new Map<string, BuiltSticker>([['a', s]])
const placed = (label: number): Placed => ({
  instanceId: `i${label}`,
  stickerId: 'a',
  label,
  xMm: 20,
  yMm: 19.05,
  rotation: 0,
  wMm: 10,
  hMm: 10
})
const labels = [
  { lengthMm: 50.8, placed: [placed(0)] },
  { lengthMm: 50.8, placed: [placed(1)] }
]

function recorder(failPdfOn?: number) {
  const calls: string[] = []
  const raws: Uint8Array[] = []
  let pdfCount = 0
  return {
    calls,
    raws,
    io: {
      submitPdf: async (_q: string, _pdf: Uint8Array, title: string) => {
        pdfCount++
        if (failPdfOn === pdfCount) throw new Error('lp: The printer or class does not exist.')
        calls.push(`P${title.match(/label (\d+)/)![1]}`)
        return `q-${calls.length}`
      },
      submitRaw: async (_q: string, bytes: Uint8Array, title: string) => {
        calls.push(`C${title.match(/label (\d+)/)![1]}`)
        raws.push(bytes)
        return `q-${calls.length}`
      },
      log: () => {}
    }
  }
}

test('print+cut sends print then cut per label, per copy', async () => {
  const r = recorder()
  const out = await sendLabels(
    'q',
    labels,
    stickers,
    PRESETS[0],
    { mode: 'print+cut', copies: 2, colorMode: 'material' },
    r.io
  )
  expect(r.calls).toEqual(['P1', 'C1', 'P2', 'C2', 'P1', 'C1', 'P2', 'C2'])
  expect(out.jobs).toHaveLength(8)
})

test('cut jobs apply the material calibration', async () => {
  const r = recorder()
  await sendLabels(
    'q',
    labels,
    stickers,
    PRESETS[0],
    { mode: 'cut', copies: 1, colorMode: 'material' },
    r.io
  )
  const hp = Buffer.from(r.raws[0].slice(16)).toString('latin1')
  // the sticker's first cut point (20, 19.05) mm on a 2 in label, through the material's calibration
  const c = toCommanded({ x: 20, y: 19.05 }, PRESETS[0].calibration, 50.8)
  expect(hp).toContain(`PU${Math.round(c.x / 0.0254)},${Math.round(c.y / 0.0254)};`)
  expect(Math.round(c.y / 0.0254)).not.toBe(750) // the correction is applied (19.05 mm uncorrected = 750)
  expect(r.calls).toEqual(['C1', 'C2'])
})

test('a failed print never sends the cut (Review Focus 4)', async () => {
  const r = recorder(1)
  await expect(
    sendLabels(
      'q',
      labels,
      stickers,
      PRESETS[0],
      { mode: 'print+cut', copies: 1, colorMode: 'material' },
      r.io
    )
  ).rejects.toThrow(/label 1/)
  expect(r.raws).toHaveLength(0)
  expect(r.calls).toEqual([])
})

test('every job is built and checked before anything is sent', async () => {
  const r = recorder()
  const tooLow: Placed = { ...placed(1), yMm: 45 } // its cut runs into the bottom edge band of a 50.8 mm label
  const bad = [
    { lengthMm: 50.8, placed: [placed(0)] },
    { lengthMm: 50.8, placed: [tooLow] }
  ]
  await expect(
    sendLabels(
      'q',
      bad,
      stickers,
      PRESETS[0],
      { mode: 'print+cut', copies: 1, colorMode: 'material' },
      r.io
    )
  ).rejects.toThrow(/label 2/)
  expect(r.calls).toEqual([])
})
