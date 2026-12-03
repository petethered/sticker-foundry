import { encode } from 'fast-png'
import { degrees, PDFDocument, type PDFImage } from 'pdf-lib'
import type { Placed } from '../layout/pack'
import type { BuiltSticker } from '../sticker'
import type { Path, Pt } from '../types'
import { PAGE_WIDTH_PT } from '../printer/device'
import { mmToPt } from '../units'

export type Label = { lengthMm: number; placed: Placed[] }

/** A sheet background as stored: PNG or JPEG bytes. */
export type Background = { bytes: Uint8Array; format: 'png' | 'jpg' }

/** Where an image w × h goes to cover a box bw × bh, centred and cropped (CSS background-size: cover). */
export function coverRect(
  w: number,
  h: number,
  bw: number,
  bh: number
): { x: number; y: number; width: number; height: number } {
  const k = Math.max(bw / w, bh / h)
  return { x: (bw - w * k) / 2, y: (bh - h * k) / 2, width: w * k, height: h * k }
}

/** The format a background is stored in, from its path. */
export const backgroundFormat = (path: string): Background['format'] =>
  /\.jpe?g$/i.test(path) ? 'jpg' : 'png'

/** A point in a sticker's local mm frame (W × H), turned 90° clockwise on screen into an H × W frame. */
const rotateCw = (p: Pt, stickerHeightMm: number): Pt => ({ x: stickerHeightMm - p.y, y: p.x })

/**
 * One label as a PDF page (306 pt × label length). The background, if any, covers the whole page
 * first. Each sticker raster is embedded once as PNG and drawn at its placement; rotation 90 turns
 * it clockwise, matching labelCutPaths.
 */
export async function buildLabelPdf(
  label: Label,
  stickers: Map<string, BuiltSticker>,
  background?: Background
): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const pageH = mmToPt(label.lengthMm)
  const page = doc.addPage([PAGE_WIDTH_PT, pageH])
  if (background) {
    const bg =
      background.format === 'jpg'
        ? await doc.embedJpg(background.bytes)
        : await doc.embedPng(background.bytes)
    // the page box crops whatever runs past the edges
    page.drawImage(bg, coverRect(bg.width, bg.height, PAGE_WIDTH_PT, pageH))
  }
  const images = new Map<string, PDFImage>()
  for (const p of label.placed) {
    const s = stickers.get(p.stickerId)
    if (!s) throw new Error(`No built sticker for ${p.stickerId}`)
    let image = images.get(p.stickerId)
    if (!image) {
      const png = encode({
        width: s.raster.width,
        height: s.raster.height,
        data: s.raster.data,
        channels: 4,
        depth: 8
      })
      image = await doc.embedPng(png)
      images.set(p.stickerId, image)
    }
    const w = mmToPt(s.widthMm),
      h = mmToPt(s.heightMm)
    const left = mmToPt(p.xMm),
      top = pageH - mmToPt(p.yMm)
    if (p.rotation === 90)
      page.drawImage(image, { x: left, y: top, width: w, height: h, rotate: degrees(-90) })
    else page.drawImage(image, { x: left, y: top - h, width: w, height: h })
  }
  return doc.save()
}

/** The label's cut paths in page mm (top-left origin), rotated and translated per placement. */
export function labelCutPaths(label: Label, stickers: Map<string, BuiltSticker>): Path[] {
  const out: Path[] = []
  for (const p of label.placed) {
    const s = stickers.get(p.stickerId)
    if (!s) throw new Error(`No built sticker for ${p.stickerId}`)
    for (const path of s.cutPaths)
      out.push(
        path.map((q) => {
          const r = p.rotation === 90 ? rotateCw(q, s.heightMm) : q
          return { x: p.xMm + r.x, y: p.yMm + r.y }
        })
      )
  }
  return out
}
