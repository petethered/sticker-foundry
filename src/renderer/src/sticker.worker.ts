/// <reference lib="webworker" />
import {
  artStats,
  buildStickers,
  type ArtStats,
  type BuiltSticker,
  type StickerSettings
} from '../../core/sticker'
import type { Rgba } from '../../core/types'

export type WorkerRequest =
  | { reqId: number; kind: 'build'; bytes: Uint8Array; settings: StickerSettings }
  | { reqId: number; kind: 'stats'; bytes: Uint8Array; settings: StickerSettings }
export type WorkerResponse =
  | { reqId: number; kind: 'build'; pieces: BuiltSticker[] }
  | { reqId: number; kind: 'stats'; stats: ArtStats }
  | { reqId: number; error: string }

const ctx = self as unknown as DedicatedWorkerGlobalScope

async function decode(bytes: Uint8Array): Promise<Rgba> {
  const bitmap = await createImageBitmap(new Blob([bytes as BlobPart]), {
    premultiplyAlpha: 'none',
    colorSpaceConversion: 'none'
  })
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
  const g = canvas.getContext('2d', { willReadFrequently: true })
  if (!g) throw new Error('Could not read the image (no 2D canvas).')
  g.drawImage(bitmap, 0, 0)
  const img = g.getImageData(0, 0, bitmap.width, bitmap.height)
  bitmap.close()
  return { width: img.width, height: img.height, data: img.data }
}

ctx.onmessage = async (e: MessageEvent<WorkerRequest>) => {
  const req = e.data
  try {
    const src = await decode(req.bytes)
    if (req.kind === 'stats') {
      ctx.postMessage({
        reqId: req.reqId,
        kind: 'stats',
        stats: artStats(src, req.settings)
      } satisfies WorkerResponse)
      return
    }
    const pieces = buildStickers(src, req.settings)
    ctx.postMessage(
      { reqId: req.reqId, kind: 'build', pieces } satisfies WorkerResponse,
      pieces.map((p) => p.raster.data.buffer)
    )
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    ctx.postMessage({
      reqId: req.reqId,
      error: /decode|source image/i.test(message)
        ? 'This file is not an image the app can read (use PNG, JPEG, WebP or HEIC).'
        : message
    } satisfies WorkerResponse)
  }
}
