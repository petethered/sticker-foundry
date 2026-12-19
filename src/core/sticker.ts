import {
  clearedPixels,
  peelBorder,
  removeEdgeRails,
  removeFlatBackground,
  removePaleSlivers,
  restoreWhiteArt
} from './image/background'
import {
  cleanHalo,
  cropImage,
  cropMask,
  downscale,
  fillOutside,
  padImage,
  padMask,
  type RimFill
} from './image/finish'
import {
  alphaMask,
  closeMask,
  emptyMask,
  fillHoles,
  growMask,
  labelComponents,
  maskBounds,
  removeSpecks,
  removeTinyPieces
} from './image/mask'
import { rotateImage, rotateMask } from './image/rotate'
import { simplifyPath, smoothPath, traceOuter } from './geometry/contour'
import { circlePath, rasterizePath, rectPath, roundRectPath } from './geometry/shapes'
import type { Mask, Path, Rgba } from './types'
import { MM_PER_IN } from './units'

export interface StickerSettings {
  /** Print height of the whole source image in mm; width follows the aspect ratio. */
  heightMm: number
  alphaThreshold: number
  speckMinAreaMm2: number
  fillHoles: boolean
  /** auto = remove a flat background only when the image has no transparent pixels. */
  background: 'auto' | 'on' | 'off'
  bgTolerance: number
  /** Remove an existing white die-cut border (sticker mockups); auto = only when one is detected. */
  peel: 'auto' | 'off'
  /** Halo cleanup radius in work pixels (600 dpi). */
  haloPx: number
  pieces: 'join' | 'separate'
  /**
   * Leave out pieces under 2% of the largest piece's art (stray stars, dots). Joined: pieces that
   * stay apart beyond the rim. Separate: any such piece.
   */
  dropTinyPieces: boolean
  shape: 'trace' | 'circle' | 'roundrect' | 'square'
  rimMm: number
  rimFill: RimFill
  bleedMm: number
  /** 0..1 → simplify tolerance 0.25 + smoothing × 1.5 px. */
  smoothing: number
  /** rounded = 2 Chaikin iterations on the traced cut. */
  corners: 'rounded' | 'sharp'
  /** Turns the art clockwise, degrees. Its scale stays: heightMm is the unturned image's height. */
  rotationDeg: number
  /** Set once the user turns the art: layouts then keep it as turned, never adding a 90° turn. */
  turnLocked: boolean
}

export const DEFAULT_SETTINGS: StickerSettings = {
  heightMm: 50,
  alphaThreshold: 128,
  speckMinAreaMm2: 0.5,
  fillHoles: true,
  background: 'auto',
  bgTolerance: 12,
  peel: 'auto',
  haloPx: 1,
  pieces: 'join',
  dropTinyPieces: true,
  shape: 'trace',
  rimMm: 1.5,
  rimFill: { kind: 'white' },
  bleedMm: 0.75,
  smoothing: 0.5,
  corners: 'rounded',
  rotationDeg: 0,
  turnLocked: false
}

/** Notes shown under a sticker. 'border-removed' is informational: an old white border was peeled off. */
export type StickerWarning = 'low-res' | 'no-background-found' | 'border-removed'

export interface BuiltSticker {
  /** Raster extent including rim and bleed. */
  widthMm: number
  heightMm: number
  /** Print raster at the work resolution (≤ 600 dpi). */
  raster: Rgba
  /** Cut paths in mm, relative to the raster's top-left. */
  cutPaths: Path[]
  removedSpecks: number
  /** Tiny pieces left out (dropTinyPieces). */
  droppedPieces: number
  sourceDpi: number
  warnings: StickerWarning[]
}

export class StickerError extends Error {
  readonly code: 'empty'
  constructor(code: 'empty') {
    super(
      'Nothing to cut: the image is empty after cleanup. Try a lower Edge setting or smaller Specks.'
    )
    this.name = 'StickerError'
    this.code = code
  }
}

export const WORK_DPI = 600
export const LOW_RES_DPI = 300
/** Rounded corners are cut at most this far along each side, so the cut stays within the bleed. */
const MAX_CORNER_CUT_MM = 0.5
/** White art cleared by the background step comes back when art lies this close on both sides. */
const WHITE_ART_REACH_MM = 1.5
/** A piece under this share of the largest piece's art is tiny. */
const TINY_PIECE_SHARE = 0.02

/** How the art groups into one cut when pieces are joined: closed across gaps narrower than the rim. */
const joinShape = (mask: Mask, s: StickerSettings, pxPerMm: number): Mask =>
  closeMask(mask, s.rimMm * pxPerMm)

function hasTransparency(img: Rgba, threshold: number): boolean {
  for (let i = 3; i < img.data.length; i += 4) if (img.data[i] < threshold) return true
  return false
}

/**
 * Prepares the work image and the cleaned art mask (steps 1-4 of the pipeline).
 * The image is downscaled to 600 dpi at its print height, or to fit `maxDimPx` when given.
 */
export function prepareArt(
  src: Rgba,
  s: StickerSettings,
  maxDimPx?: number
): {
  img: Rgba
  mask: Mask
  pxPerMm: number
  removed: number
  dropped: number
  noBackground: boolean
  peeled: boolean
} {
  const maxH = Math.max(1, Math.round((s.heightMm / MM_PER_IN) * WORK_DPI))
  let img = maxDimPx
    ? downscale(src, maxDimPx, maxDimPx)
    : downscale(src, Number.MAX_SAFE_INTEGER, maxH)
  let noBackground = false
  let background: { before: Rgba; cleared: Mask } | null = null
  if (
    s.background === 'on' ||
    (s.background === 'auto' && !hasTransparency(img, s.alphaThreshold))
  ) {
    const cleared = removeFlatBackground(img, s.bgTolerance)
    if (cleared) {
      background = { before: img, cleared: clearedPixels(img, cleared, s.alphaThreshold) }
      img = cleared
    } else noBackground = true
  }
  let peeled = false
  if (s.peel === 'auto') {
    const p = peelBorder(img, s.alphaThreshold)
    if (p) {
      img = p
      peeled = true
    }
  }
  // Scale from the unturned image, so turning the art doesn't resize it.
  const pxPerMm = img.height / s.heightMm
  // Turned after the background steps, which look for it along the image's own edges.
  if (s.rotationDeg) {
    img = rotateImage(img, s.rotationDeg)
    if (background)
      background = {
        before: rotateImage(background.before, s.rotationDeg),
        cleared: rotateMask(background.cleared, s.rotationDeg)
      }
  }
  const { mask: despecked, removed } = removeSpecks(
    alphaMask(img, s.alphaThreshold),
    s.speckMinAreaMm2 * pxPerMm * pxPerMm
  )
  const { mask: noSlivers } = removePaleSlivers(img, despecked)
  const { mask: noRails } = removeEdgeRails(img, noSlivers)
  // separately cut pieces stay apart: white between them is background, not art
  const clean =
    background && s.pieces === 'join'
      ? restoreWhiteArt(
          img,
          background.before,
          noRails,
          background.cleared,
          WHITE_ART_REACH_MM * pxPerMm
        )
      : noRails
  const filled = s.fillHoles ? fillHoles(clean) : clean
  // pieces group the way they will be cut
  const { mask, removed: dropped } = s.dropTinyPieces
    ? removeTinyPieces(
        filled,
        s.pieces === 'join' ? joinShape(filled, s, pxPerMm) : filled,
        TINY_PIECE_SHARE
      )
    : { mask: filled, removed: 0 }
  return { img, mask, pxPerMm, removed, dropped, noBackground, peeled }
}

/** Cut region (mask) and cut path for one piece, in the padded canvas. */
function cutRegion(
  art: Mask,
  s: StickerSettings,
  rimPx: number,
  pxPerMm: number
): { region: Mask; paths: Path[] } {
  const { width: w, height: h } = art
  if (s.shape === 'trace') {
    const region = growMask(art, rimPx)
    const tol = 0.25 + s.smoothing * 1.5
    const paths = traceOuter(region).map((p) => {
      const simple = simplifyPath(p, tol)
      return s.corners === 'rounded' ? smoothPath(simple, 2, MAX_CORNER_CUT_MM * pxPerMm) : simple
    })
    return { region, paths }
  }
  const b = maskBounds(art)!
  const bw = b.x1 - b.x0,
    bh = b.y1 - b.y0
  const cx = (b.x0 + b.x1) / 2,
    cy = (b.y0 + b.y1) / 2
  let path: Path
  if (s.shape === 'circle') {
    let r2 = 0
    for (let y = b.y0; y < b.y1; y++)
      for (let x = b.x0; x < b.x1; x++)
        if (art.data[y * w + x]) r2 = Math.max(r2, (x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2)
    path = circlePath(cx, cy, Math.sqrt(r2) + Math.SQRT1_2 + rimPx)
  } else if (s.shape === 'square') {
    const side = Math.max(bw, bh) + 2 * rimPx
    path = rectPath(cx - side / 2, cy - side / 2, side, side)
  } else {
    const radius = Math.max(rimPx, 2 * pxPerMm)
    path = roundRectPath(b.x0 - rimPx, b.y0 - rimPx, bw + 2 * rimPx, bh + 2 * rimPx, radius)
  }
  return { region: rasterizePath(path, w, h), paths: [path] }
}

/** Extra canvas needed around the art bounds for the shape, rim and bleed. */
function padFor(art: Mask, s: StickerSettings, rimPx: number, bleedPx: number): number {
  const b = maskBounds(art)!
  const bw = b.x1 - b.x0,
    bh = b.y1 - b.y0
  const shapeExtra =
    s.shape === 'circle'
      ? Math.hypot(bw, bh) / 2 - Math.min(bw, bh) / 2 + 1
      : s.shape === 'square'
        ? Math.abs(bw - bh) / 2
        : 0
  return Math.ceil(shapeExtra + rimPx + bleedPx) + 2
}

/**
 * Steps 6-9 for one piece: halo cleanup, cut region, paint, crop, convert to mm.
 * `shape` is the piece's cut mask (closed when joining); `paint` is its real art pixels.
 */
function finishPiece(
  img: Rgba,
  shape: Mask,
  paint: Mask,
  s: StickerSettings,
  pxPerMm: number
): { raster: Rgba; cutPaths: Path[] } {
  const b = maskBounds(shape)!
  const piecePaint = cropMask(paint, b.x0, b.y0, b.x1, b.y1)
  const pieceImg = cleanHalo(cropImage(img, b.x0, b.y0, b.x1, b.y1), piecePaint, s.haloPx)
  const pieceArt = cropMask(shape, b.x0, b.y0, b.x1, b.y1)
  const rimPx = s.rimMm * pxPerMm
  const bleedPx = s.bleedMm * pxPerMm
  const pad = padFor(pieceArt, s, rimPx, bleedPx)
  const paddedArt = padMask(pieceArt, pad)
  const paddedImg = padImage(pieceImg, pad)
  const { region, paths } = cutRegion(paddedArt, s, rimPx, pxPerMm)
  const area = growMask(region, bleedPx)
  const painted = fillOutside(paddedImg, padMask(piecePaint, pad), area, s.rimFill)
  const ab = maskBounds(area)!
  const raster = cropImage(painted, ab.x0, ab.y0, ab.x1, ab.y1)
  const cutPaths = paths.map((p) =>
    p.map((q) => ({ x: (q.x - ab.x0) / pxPerMm, y: (q.y - ab.y0) / pxPerMm }))
  )
  return { raster, cutPaths }
}

/** Runs the sticker pipeline. 'separate' gives one sticker per connected piece. Throws StickerError('empty'). */
export function buildStickers(src: Rgba, s: StickerSettings): BuiltSticker[] {
  const sourceDpi = src.height / (s.heightMm / MM_PER_IN)
  const { img, mask, pxPerMm, removed, dropped, noBackground, peeled } = prepareArt(src, s)
  if (!maskBounds(mask)) throw new StickerError('empty')

  const pieces: { shape: Mask; paint: Mask }[] = []
  if (s.pieces === 'join') pieces.push({ shape: joinShape(mask, s, pxPerMm), paint: mask })
  else {
    const { labels, count } = labelComponents(mask)
    for (let k = 1; k <= count; k++) {
      const piece = emptyMask(mask.width, mask.height)
      for (let i = 0; i < labels.length; i++) if (labels[i] === k) piece.data[i] = 1
      pieces.push({ shape: piece, paint: piece })
    }
  }

  const warnings: StickerWarning[] = []
  if (sourceDpi < LOW_RES_DPI) warnings.push('low-res')
  if (noBackground) warnings.push('no-background-found')
  if (peeled) warnings.push('border-removed')

  return pieces.map(({ shape, paint }) => {
    const { raster, cutPaths } = finishPiece(img, shape, paint, s, pxPerMm)
    return {
      widthMm: raster.width / pxPerMm,
      heightMm: raster.height / pxPerMm,
      raster,
      cutPaths,
      removedSpecks: removed,
      droppedPieces: dropped,
      sourceDpi,
      warnings: [...warnings]
    }
  })
}

/** Size of the pre-pass image used to measure art for sticker sheets. */
const STATS_MAX_PX = 150

/**
 * Cheap pre-pass (≤ 150 px) measuring the cleaned art: aspect (w/h of the mask's bounding box),
 * fillRatio (mask pixels / box pixels), and heightFrac (box height / the unturned image's height,
 * which is what heightMm sizes).
 * Throws StickerError('empty') like buildStickers.
 */
export type ArtStats = { aspect: number; fillRatio: number; heightFrac: number }

export function artStats(src: Rgba, s: StickerSettings): ArtStats {
  const { mask, pxPerMm } = prepareArt(src, s, STATS_MAX_PX)
  const b = maskBounds(mask)
  if (!b) throw new StickerError('empty')
  const bw = b.x1 - b.x0,
    bh = b.y1 - b.y0
  let n = 0
  for (const v of mask.data) n += v
  return { aspect: bw / bh, fillRatio: n / (bw * bh), heightFrac: bh / (pxPerMm * s.heightMm) }
}
