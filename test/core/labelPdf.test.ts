import { unzlibSync } from 'fflate'
import { PDFArray, PDFDict, PDFDocument, PDFName, type PDFRawStream } from 'pdf-lib'
import { expect, test } from 'vitest'
import type { Placed } from '../../src/core/layout/pack'
import { encode } from 'fast-png'
import { buildLabelPdf, coverRect, labelCutPaths } from '../../src/core/render/labelPdf'
import type { BuiltSticker } from '../../src/core/sticker'
import { fakeSticker } from '../fixtures'

const place = (id: string, x: number, y: number, rotation: 0 | 90, s: BuiltSticker): Placed => ({
  instanceId: `${id}@${x},${y}`,
  stickerId: id,
  label: 0,
  xMm: x,
  yMm: y,
  rotation,
  wMm: rotation ? s.heightMm : s.widthMm,
  hMm: rotation ? s.widthMm : s.heightMm
})

test('label PDF is 306 pt wide, label-length tall, with one image per distinct sticker', async () => {
  const a = fakeSticker(),
    b = fakeSticker(15, 15)
  const stickers = new Map([
    ['a', a],
    ['b', b]
  ])
  const label = {
    lengthMm: 101.6,
    placed: [place('a', 5, 5, 0, a), place('a', 30, 5, 90, a), place('b', 5, 50, 0, b)]
  }
  const doc = await PDFDocument.load(await buildLabelPdf(label, stickers))
  const page = doc.getPages()[0]
  expect(page.getMediaBox()).toEqual({ x: 0, y: 0, width: 306, height: 288 })
  const xobjects = page.node.Resources()!.lookup(PDFName.of('XObject'), PDFDict)
  // pdf-lib names each draw separately; count the distinct image objects behind those names
  const refs = new Set(xobjects.keys().map((k) => xobjects.get(k)!.toString()))
  expect(refs.size).toBe(2)
})

test('cut paths are placed on the page and rotated clockwise when the sticker is rotated', () => {
  const a = fakeSticker(10, 20)
  const [p0] = labelCutPaths(
    { lengthMm: 50, placed: [place('a', 5, 7, 0, a)] },
    new Map([['a', a]])
  )
  expect(p0[0]).toEqual({ x: 6, y: 8 })
  const [p90] = labelCutPaths(
    { lengthMm: 50, placed: [place('a', 5, 7, 90, a)] },
    new Map([['a', a]])
  )
  // local (1,1) of a 10×20 sticker → rotated (20−1, 1) → page (5+19, 7+1)
  expect(p90[0]).toEqual({ x: 24, y: 8 })
  const xs = p90.map((q) => q.x),
    ys = p90.map((q) => q.y)
  expect(Math.max(...xs)).toBeLessThanOrEqual(5 + 20)
  expect(Math.max(...ys)).toBeLessThanOrEqual(7 + 10)
})

test('coverRect fills the box, centred, cropping the long side', () => {
  expect(coverRect(200, 100, 100, 100)).toEqual({ x: -50, y: 0, width: 200, height: 100 })
  expect(coverRect(10, 40, 20, 20)).toEqual({ x: 0, y: -30, width: 20, height: 80 })
})

test('a sheet background is drawn first, scaled to cover the whole page', async () => {
  const a = fakeSticker()
  const png = encode({
    width: 4,
    height: 2,
    data: new Uint8ClampedArray(4 * 2 * 4).fill(255),
    channels: 4,
    depth: 8
  })
  const bytes = await buildLabelPdf(
    { lengthMm: 50.8, placed: [place('a', 5, 5, 0, a)] },
    new Map([['a', a]]),
    { bytes: png, format: 'png' }
  )
  const doc = await PDFDocument.load(bytes)
  const page = doc.getPages()[0]
  const xobjects = page.node.Resources()!.lookup(PDFName.of('XObject'), PDFDict)
  expect(new Set(xobjects.keys().map((k) => xobjects.get(k)!.toString())).size).toBe(2)
  // drawn first, scaled to cover the 306 × 144 pt page: the 2:1 image becomes 306 × 153, centred
  const contents = page.node.Contents()!
  const streams =
    contents instanceof PDFArray ? contents.asArray().map((r) => doc.context.lookup(r)) : [contents]
  const ops = streams
    .map((st) => new TextDecoder().decode(unzlibSync((st as PDFRawStream).contents)))
    .join('\n')
  // pdf-lib moves to the corner, then scales: the background block comes before any sticker
  expect(ops).toMatch(/^q\n1 0 0 1 0 -4\.5 cm\n1 0 0 1 0 0 cm\n306 0 0 153 0 0 cm\n/)
})
