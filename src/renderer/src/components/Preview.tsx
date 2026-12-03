import { useEffect, useRef, useState } from 'react'
import { fitScale, insideUsable, type Placed } from '../../../core/layout/pack'
import { coverRect, labelCutPaths } from '../../../core/render/labelPdf'
import type { BuiltSticker } from '../../../core/sticker'
import type { Rgba } from '../../../core/types'
import { inches, unplaceableText } from '../copy'
import { stickerOfPiece, useStore } from '../store'
import { CANVAS } from '../theme'
import { MM_PER_IN } from '../../../core/units'
import { Icon } from './Icon'
import { usePieces } from '../pieces'

/** Screen scale bounds, CSS pixels per mm; the preview fits the mat's width between them. */
const MIN_PX_PER_MM = 3
const MAX_PX_PER_MM = 6
/** Room the fit leaves beside the label: the inch rule on the left plus the mat's side margins. */
const MAT_GUTTER_PX = 160

const bitmaps = new WeakMap<Rgba, ImageBitmap>()
function bitmapFor(r: Rgba, onReady: () => void): ImageBitmap | null {
  const b = bitmaps.get(r)
  if (b) return b
  void createImageBitmap(new ImageData(new Uint8ClampedArray(r.data), r.width, r.height)).then(
    (bmp) => {
      bitmaps.set(r, bmp)
      onReady()
    }
  )
  return null
}

/** True when the sticker placed at `p` prints ink at point `m` (mm on the label). */
function printedAt(p: Placed, st: BuiltSticker | undefined, m: { x: number; y: number }): boolean {
  if (!st) return false
  let x = m.x - p.xMm,
    y = m.y - p.yMm
  // undo the layout's turn (x, y) → (h − y, x)
  if (p.rotation === 90) [x, y] = [y, st.heightMm - x]
  if (x < 0 || y < 0 || x >= st.widthMm || y >= st.heightMm) return false
  const r = st.raster
  const px = Math.floor((x / st.widthMm) * r.width),
    py = Math.floor((y / st.heightMm) * r.height)
  return r.data[(py * r.width + px) * 4 + 3] > 0
}

const backgrounds = new WeakMap<Uint8Array, ImageBitmap>()
/** The sheet background as a bitmap, decoded once per image; null until it is ready. */
function backgroundBitmap(bytes: Uint8Array, onReady: () => void): ImageBitmap | null {
  const b = backgrounds.get(bytes)
  if (b) return b
  void createImageBitmap(new Blob([bytes as BlobPart])).then((bmp) => {
    backgrounds.set(bytes, bmp)
    onReady()
  })
  return null
}

type Drag = { instanceId: string; label: number; offX: number; offY: number; x: number; y: number }

function LabelCanvas({
  index,
  lengthMm,
  placed,
  pieces,
  drag,
  setDrag,
  scale: pxPerMm
}: {
  index: number
  lengthMm: number
  placed: Placed[]
  pieces: Map<string, BuiltSticker>
  drag: Drag | null
  setDrag: (d: Drag | null) => void
  scale: number
}): React.JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null)
  const [, redraw] = useState(0)
  const { project, selectedInstance, selectInstance, pin, images } = useStore()
  const bgBytes = project.background ? images.get(project.background.image) : undefined
  const page = project.page
  const widthMm = page.printableWidthMm
  const shown = placed.map((p) =>
    drag && drag.label === index && drag.instanceId === p.instanceId
      ? { ...p, xMm: drag.x, yMm: drag.y }
      : p
  )

  useEffect(() => {
    const c = ref.current
    if (!c) return
    const dpr = window.devicePixelRatio || 1
    const s = pxPerMm * dpr
    c.width = Math.round(widthMm * s)
    c.height = Math.round(lengthMm * s)
    const g = c.getContext('2d')!
    g.setTransform(s, 0, 0, s, 0, 0)
    g.fillStyle = CANVAS.stock
    g.fillRect(0, 0, widthMm, lengthMm)
    const bg = bgBytes && backgroundBitmap(bgBytes, () => redraw((n) => n + 1))
    if (bg) {
      const r = coverRect(bg.width, bg.height, widthMm, lengthMm)
      g.drawImage(bg, r.x, r.y, r.width, r.height)
    }
    // the band the knife must stay out of
    g.fillStyle = CANVAS.edgeBand
    const e = page.edgeMm
    g.fillRect(0, 0, widthMm, e)
    g.fillRect(0, lengthMm - e, widthMm, e)
    g.fillRect(0, e, e, lengthMm - 2 * e)
    g.fillRect(widthMm - e, e, e, lengthMm - 2 * e)
    for (const p of shown) {
      const st = pieces.get(p.stickerId)
      if (!st) continue
      const bmp = bitmapFor(st.raster, () => redraw((n) => n + 1))
      if (bmp) {
        g.save()
        g.translate(p.xMm, p.yMm)
        if (p.rotation === 90) {
          g.translate(st.heightMm, 0)
          g.rotate(Math.PI / 2)
        }
        g.drawImage(bmp, 0, 0, st.widthMm, st.heightMm)
        g.restore()
      }
    }
    g.strokeStyle = CANVAS.cut
    g.lineWidth = 1.2 / pxPerMm
    g.setLineDash([3 / pxPerMm, 2 / pxPerMm])
    for (const path of labelCutPaths(
      { lengthMm, placed: shown.filter((p) => pieces.has(p.stickerId)) },
      pieces
    )) {
      g.beginPath()
      path.forEach((q, i) => (i ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y)))
      g.closePath()
      g.stroke()
    }
    g.setLineDash([])
    const sel = shown.find((p) => p.instanceId === selectedInstance)
    if (sel) {
      // corner brackets, so the frame never hides the cut line it surrounds
      g.strokeStyle = CANVAS.selection
      g.lineWidth = 1.5 / pxPerMm
      const k = Math.min(4, sel.wMm / 3, sel.hMm / 3)
      const o = 1.2
      const [x0, y0, x1, y1] = [
        sel.xMm - o,
        sel.yMm - o,
        sel.xMm + sel.wMm + o,
        sel.yMm + sel.hMm + o
      ]
      g.beginPath()
      for (const [x, y, dx, dy] of [
        [x0, y0, 1, 1],
        [x1, y0, -1, 1],
        [x0, y1, 1, -1],
        [x1, y1, -1, -1]
      ]) {
        g.moveTo(x + dx * k, y)
        g.lineTo(x, y)
        g.lineTo(x, y + dy * k)
      }
      g.stroke()
    }
  })

  const toMm = (e: React.PointerEvent): { x: number; y: number } => {
    const r = ref.current!.getBoundingClientRect()
    return { x: (e.clientX - r.left) / pxPerMm, y: (e.clientY - r.top) / pxPerMm }
  }

  return (
    <figure className="label">
      <figcaption>
        <span className="label-name">Label {index + 1}</span>
        <span className="label-size">
          {inches(lengthMm)} ({lengthMm.toFixed(1)} mm)
        </span>
      </figcaption>
      <div className="label-body">
        <Ruler lengthMm={lengthMm} scale={pxPerMm} />
        <canvas
          ref={ref}
          data-label={index}
          style={{ width: widthMm * pxPerMm, height: lengthMm * pxPerMm }}
          onPointerDown={(e) => {
            const m = toMm(e)
            // Nested stickers' boxes overlap, so the one actually printed under the pointer wins.
            const under = [...placed].reverse()
            const hit =
              under.find((p) => printedAt(p, pieces.get(p.stickerId), m)) ??
              under.find(
                (p) => m.x >= p.xMm && m.x <= p.xMm + p.wMm && m.y >= p.yMm && m.y <= p.yMm + p.hMm
              )
            selectInstance(hit?.instanceId ?? null)
            if (!hit) return
            if (project.layoutMode === 'sheet') return // the sheet builder places stickers
            ;(e.target as HTMLCanvasElement).setPointerCapture(e.pointerId)
            setDrag({
              instanceId: hit.instanceId,
              label: index,
              offX: m.x - hit.xMm,
              offY: m.y - hit.yMm,
              x: hit.xMm,
              y: hit.yMm
            })
          }}
          onPointerMove={(e) => {
            if (!drag || drag.label !== index) return
            const m = toMm(e)
            setDrag({ ...drag, x: m.x - drag.offX, y: m.y - drag.offY })
          }}
          onPointerUp={() => {
            if (!drag || drag.label !== index) return
            const p = placed.find((q) => q.instanceId === drag.instanceId)
            setDrag(null)
            if (!p || (Math.abs(drag.x - p.xMm) < 0.2 && Math.abs(drag.y - p.yMm) < 0.2)) return
            if (insideUsable({ xMm: drag.x, yMm: drag.y, wMm: p.wMm, hMm: p.hMm }, page, lengthMm))
              pin(p.instanceId, { label: index, xMm: drag.x, yMm: drag.y, rotation: p.rotation })
          }}
        />
      </div>
    </figure>
  )
}

/** An inch rule down the side of a label, ticked every 1/8 in, at the preview's true scale. */
function Ruler({ lengthMm, scale }: { lengthMm: number; scale: number }): React.JSX.Element {
  const eighths = Math.floor((lengthMm / MM_PER_IN) * 8)
  const ticks = Array.from({ length: eighths + 1 }, (_, i) => i)
  const h = lengthMm * scale
  return (
    <svg className="ruler" width={26} height={h} viewBox={`0 0 26 ${h}`} aria-hidden="true">
      {ticks.map((i) => {
        const y = (i / 8) * MM_PER_IN * scale
        const len = i % 8 === 0 ? 12 : i % 4 === 0 ? 8 : i % 2 === 0 ? 5 : 3
        return <line key={i} x1={26 - len} x2={26} y1={y + 0.5} y2={y + 0.5} />
      })}
      {ticks
        .filter((i) => i % 8 === 0 && i > 0)
        .map((i) => (
          <text key={i} x={11} y={(i / 8) * MM_PER_IN * scale + 4} textAnchor="end">
            {i / 8}
          </text>
        ))}
    </svg>
  )
}

/** The labels as they'll print, stacked like the roll, with cut lines, totals and problems. */
export function Preview(): React.JSX.Element {
  const { layout, project, selectedInstance, pin, updateSettings } = useStore()
  const pieces = usePieces()
  const [drag, setDrag] = useState<Drag | null>(null)
  const matRef = useRef<HTMLElement>(null)
  const [scale, setScale] = useState(4)
  useEffect(() => {
    const el = matRef.current
    if (!el) return
    const fit = (): void =>
      setScale(
        Math.max(
          MIN_PX_PER_MM,
          Math.min(MAX_PX_PER_MM, (el.clientWidth - MAT_GUTTER_PX) / project.page.printableWidthMm)
        )
      )
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [project.page.printableWidthMm])
  const selected = layout.labels
    .flatMap((l) => l.placed)
    .find((p) => p.instanceId === selectedInstance)

  const sheetMode = project.layoutMode === 'sheet'
  /** The label length stickers must fit: the sheet length, a fixed length, or the 12 in maximum. */
  const limitPage = sheetMode
    ? { ...project.page, length: { mode: 'fixed' as const, mm: project.sheet.lengthMm } }
    : project.page
  const limitLength =
    limitPage.length.mode === 'fixed' ? limitPage.length.mm : limitPage.maxLengthMm
  const scaleToFit = (pid: string): void => {
    const st = pieces.get(pid)
    const sticker = project.stickers.find((s) => s.id === stickerOfPiece(pid))
    if (!st || !sticker) return
    const fit = fitScale(st.widthMm, st.heightMm, limitPage)
    updateSettings(sticker.id, {
      heightMm: Math.floor(sticker.settings.heightMm * fit * 10) / 10
    })
  }
  const rotated = selected && {
    ...selected,
    rotation: (selected.rotation === 90 ? 0 : 90) as 0 | 90,
    wMm: selected.hMm,
    hMm: selected.wMm
  }
  const rotateFits =
    rotated && insideUsable(rotated, project.page, layout.labels[selected.label]?.lengthMm ?? 0)

  return (
    <section
      className="mat"
      aria-label="Layout preview"
      ref={matRef}
      style={{ '--in': `${MM_PER_IN * scale}px` } as React.CSSProperties}
    >
      <div className="mat-bar">
        <span className="totals">
          Labels: {layout.labels.length}, {layout.usedPct.toFixed(0)}% of the stock used
        </span>
        {selected && !sheetMode && (
          <span className="mat-tools">
            <button
              type="button"
              className="button small"
              disabled={!rotateFits}
              title={
                rotateFits
                  ? undefined
                  : 'Turned, it would run past the label edge. Drag it somewhere roomier first.'
              }
              onClick={() =>
                pin(selected.instanceId, {
                  label: selected.label,
                  xMm: selected.xMm,
                  yMm: selected.yMm,
                  rotation: rotated!.rotation
                })
              }
            >
              <Icon name="rotate" size={14} />
              Rotate
            </button>
            {project.pins[selected.instanceId] && (
              <button
                type="button"
                className="button small"
                onClick={() => pin(selected.instanceId, null)}
              >
                <Icon name="unpin" size={14} />
                Unpin
              </button>
            )}
          </span>
        )}
      </div>
      {layout.unplaceable.length > 0 && (
        <ul className="problems" aria-label="Stickers that don’t fit">
          {layout.unplaceable.map((u) => {
            const hash = u.instanceId.lastIndexOf('#')
            const pid = hash < 0 ? u.instanceId : u.instanceId.slice(0, hash)
            const name = project.stickers.find((s) => s.id === stickerOfPiece(pid))?.name ?? pid
            return (
              <li key={u.instanceId}>
                <Icon name="warn" />
                <span className="problem-text">
                  {name}: {unplaceableText(u.reason, project.page, limitLength)}
                </span>
                {!(sheetMode && project.sheet.sizing === 'auto') && (
                  <button type="button" className="button small" onClick={() => scaleToFit(pid)}>
                    Scale to fit
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}
      <div className="roll">
        {layout.labels.map((l, i) => (
          <LabelCanvas
            key={i}
            index={i}
            lengthMm={l.lengthMm}
            placed={l.placed}
            pieces={pieces}
            drag={drag}
            setDrag={setDrag}
            scale={scale}
          />
        ))}
      </div>
    </section>
  )
}
