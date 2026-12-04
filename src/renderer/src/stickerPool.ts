import type { ArtStats, BuiltSticker, StickerSettings } from '../../core/sticker'
import type { WorkerRequest, WorkerResponse } from './sticker.worker'

type Pending = { resolve: (r: WorkerResponse) => void }
/** A request without its id (Omit over each member of the union). */
type UnsentRequest = WorkerRequest extends infer R
  ? R extends WorkerRequest
    ? Omit<R, 'reqId'>
    : never
  : never

/** A small pool of sticker workers; each request goes to the least busy one. */
class StickerWorkers {
  private workers: { w: Worker; busy: number }[] = []
  private pending = new Map<number, Pending>()
  private next = 1

  private pick(): { w: Worker; busy: number } {
    if (this.workers.length === 0) {
      const n = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1))
      for (let i = 0; i < n; i++) {
        const w = new Worker(new URL('./sticker.worker.ts', import.meta.url), { type: 'module' })
        const slot = { w, busy: 0 }
        w.onmessage = (e: MessageEvent<WorkerResponse>) => {
          slot.busy--
          const p = this.pending.get(e.data.reqId)
          this.pending.delete(e.data.reqId)
          p?.resolve(e.data)
        }
        this.workers.push(slot)
      }
    }
    return this.workers.reduce((a, b) => (b.busy < a.busy ? b : a))
  }

  private run(req: UnsentRequest): Promise<WorkerResponse> {
    const reqId = this.next++
    const slot = this.pick()
    slot.busy++
    return new Promise((resolve) => {
      this.pending.set(reqId, { resolve })
      // the bytes are copied (not transferred) so the store keeps the original image
      slot.w.postMessage({ ...req, reqId } as WorkerRequest)
    })
  }

  async build(bytes: Uint8Array, settings: StickerSettings): Promise<BuiltSticker[]> {
    const r = await this.run({ kind: 'build', bytes, settings })
    if ('error' in r) throw new Error(r.error)
    if (r.kind !== 'build') throw new Error('unexpected worker reply')
    return r.pieces
  }

  /** Splits a contact sheet into one PNG per sticker, in reading order. */
  async split(bytes: Uint8Array): Promise<Uint8Array[]> {
    const r = await this.run({ kind: 'split', bytes })
    if ('error' in r) throw new Error(r.error)
    if (r.kind !== 'split') throw new Error('unexpected worker reply')
    return r.pngs
  }

  async stats(bytes: Uint8Array, settings: StickerSettings): Promise<ArtStats> {
    const r = await this.run({ kind: 'stats', bytes, settings })
    if ('error' in r) throw new Error(r.error)
    if (r.kind !== 'stats') throw new Error('unexpected worker reply')
    return r.stats
  }
}

export const stickerWorkers = new StickerWorkers()
