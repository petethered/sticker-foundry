import type { PageSpec, UnplaceableReason } from '../../core/layout/pack'
import type { BuiltSticker, StickerWarning } from '../../core/sticker'
import { LOW_RES_DPI } from '../../core/sticker'
import { mmToIn } from '../../core/units'

export const WARNING_TEXT: Record<StickerWarning, (s: BuiltSticker) => string> = {
  'low-res': (s) => `${Math.round(s.sourceDpi)} dpi, may print soft (under ${LOW_RES_DPI})`,
  'no-background-found': () => 'No background found; cut is a rectangle',
  'border-removed': () => 'Old border removed'
}

/** A length in inches for display, e.g. "3.33 in". */
export const inches = (mm: number): string => `${Number(mmToIn(mm).toFixed(2))} in`

/** Why a sticker can't be placed, naming the limit actually in use. */
export function unplaceableText(
  reason: UnplaceableReason,
  page: PageSpec,
  lengthMm: number
): string {
  if (reason === 'too-big-for-cell')
    return 'Doesn’t fit its grid cell. Use a longer sheet, or fewer across.'
  return reason === 'too-wide'
    ? `Too wide for the ${inches(page.printableWidthMm)} printable width.`
    : `Too long for a ${inches(lengthMm)} label.`
}

/** An error from window.icolor, without Electron's "Error invoking remote method" wrapper. */
export function ipcErrorText(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e)
  return msg.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
}

export const mm = (v: number): string => `${v.toFixed(1)} mm`

/** Why a sticker's size changed by itself: it was too big for the label. */
export const shrunkToFitText = (name: string, artHeightMm: number): string =>
  `${name} was too big for the label, so it’s now the largest size that fits (Art height ${mm(artHeightMm)}).`
