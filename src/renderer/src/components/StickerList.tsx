import { useEffect, useRef } from 'react'
import { WARNING_TEXT } from '../copy'
import { useStore } from '../store'
import { Icon } from './Icon'
import { Thumb } from './Thumb'

/** One row per dropped image: thumbnail, name, notes and quantity. */
export function StickerList(): React.JSX.Element {
  const { project, built, selected, select, setQty, removeSticker } = useStore()
  const list = useRef<HTMLUListElement>(null)
  // A sticker picked on the label may be scrolled out of sight in the sidebar.
  useEffect(() => {
    list.current
      ?.querySelector(`[data-sticker="${selected}"]`)
      ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [selected])
  if (project.stickers.length === 0)
    return <p className="empty">Drop images anywhere in this window, or use Add images.</p>
  return (
    <ul className="sticker-list" role="listbox" aria-label="Stickers" ref={list}>
      {project.stickers.map((s) => {
        const b = built.get(s.id)
        const first = b?.status === 'ok' ? b.pieces[0] : undefined
        const cutXs = first ? first.cutPaths.flat().map((p) => p.x) : []
        const cutWidth = cutXs.length ? Math.max(...cutXs) - Math.min(...cutXs) : 0
        return (
          <li
            key={s.id}
            role="option"
            data-sticker={s.id}
            data-cut-width-mm={cutWidth ? cutWidth.toFixed(2) : undefined}
            className={s.id === selected ? 'sticker selected' : 'sticker'}
            onClick={() => select(s.id)}
            tabIndex={0}
            aria-selected={s.id === selected}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                select(s.id)
              }
            }}
          >
            <div className="thumb-box">
              {first ? (
                <Thumb raster={first.raster} size={40} />
              ) : (
                <span className="spinner" aria-label="Processing" />
              )}
            </div>
            <div className="sticker-text">
              <span className="sticker-name" title={s.name}>
                {s.name}
              </span>
              {b?.status === 'error' && (
                <span className="note error" data-error>
                  {b.error}
                </span>
              )}
              {b?.status === 'ok' && (
                <span className="note" title="Cut size, including the rim and bleed">
                  {first!.widthMm.toFixed(1)} × {first!.heightMm.toFixed(1)} mm
                  {b.pieces.length > 1 ? `, ${b.pieces.length} pieces` : ''}
                </span>
              )}
              {b?.status === 'ok' &&
                [...new Set(b.pieces.flatMap((p) => p.warnings))].map((w) => (
                  <span key={w} className={w === 'border-removed' ? 'note' : 'note warn'}>
                    {w !== 'border-removed' && <Icon name="warn" size={12} />}
                    {WARNING_TEXT[w](first!)}
                  </span>
                ))}
            </div>
            {project.layoutMode === 'free' && (
              <label className="qty" onClick={(e) => e.stopPropagation()}>
                <span className="visually-hidden">Quantity</span>
                <input
                  type="number"
                  min={0}
                  value={s.qty}
                  onChange={(e) => setQty(s.id, Number(e.target.value))}
                />
              </label>
            )}
            <button
              type="button"
              className="icon-button remove"
              aria-label={`Remove ${s.name}`}
              onClick={(e) => (e.stopPropagation(), removeSticker(s.id))}
            >
              <Icon name="close" size={14} />
            </button>
          </li>
        )
      })}
    </ul>
  )
}
