import type { BuiltSticker } from '../../core/sticker'
import { pieceId, useStore } from './store'

/** Pieces by layout id (`${stickerId}:${k}`). */
export function usePieces(): Map<string, BuiltSticker> {
  const built = useStore((s) => s.built)
  const map = new Map<string, BuiltSticker>()
  for (const [id, b] of built)
    if (b.status === 'ok') b.pieces.forEach((p, k) => map.set(pieceId(id, k), p))
  return map
}
