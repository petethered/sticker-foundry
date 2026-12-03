import { useEffect, useState } from 'react'
import { useStore } from '../store'
import { Modal } from './Modal'

/** True when the key belongs to whatever has focus (typing, a dialog), not to the layout. */
function keyBelongsToFocus(t: EventTarget | null): boolean {
  if (document.querySelector('.modal-backdrop')) return true
  if (!(t instanceof HTMLElement)) return false
  return (
    t.isContentEditable ||
    t instanceof HTMLInputElement ||
    t instanceof HTMLTextAreaElement ||
    t instanceof HTMLSelectElement
  )
}

/**
 * Backspace or Delete asks before removing a sticker: the one whose list row has focus, else
 * the selected one (picked in the list or on the label). ⌘ is allowed, as in Finder.
 */
export function RemoveSticker(): React.JSX.Element | null {
  const selected = useStore((s) => s.selected)
  const stickers = useStore((s) => s.project.stickers)
  const freeMode = useStore((s) => s.project.layoutMode === 'free')
  const removeSticker = useStore((s) => s.removeSticker)
  const setQty = useStore((s) => s.setQty)
  const [asking, setAsking] = useState<string | null>(null)
  const sticker = stickers.find((s) => s.id === asking)

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Backspace' && e.key !== 'Delete') return
      if (e.repeat || e.altKey || e.ctrlKey || keyBelongsToFocus(e.target)) return
      const row =
        e.target instanceof Element ? e.target.closest<HTMLElement>('[data-sticker]') : null
      const id = row?.dataset.sticker ?? selected
      if (!id) return
      e.preventDefault()
      setAsking(id)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selected])

  const close = (): void => setAsking(null)
  const removeAll = (): void => {
    if (sticker) removeSticker(sticker.id)
    close()
  }

  if (!sticker) return null
  // Quantity only means something in Free mode; Sheet mode places one of each.
  const copies = freeMode && sticker.qty > 1
  return (
    <Modal titleId="remove-title" onClose={close}>
      <h2 id="remove-title">Remove “{sticker.name}”?</h2>
      <p>
        {copies
          ? `All ${sticker.qty} copies come off the layout. You can undo this with ⌘Z.`
          : 'You can undo this with ⌘Z.'}
      </p>
      <div className="modal-actions">
        {copies && (
          <button
            type="button"
            className="button"
            onClick={() => {
              setQty(sticker.id, sticker.qty - 1)
              close()
            }}
          >
            Remove one copy
          </button>
        )}
        <span className="modal-actions-gap" />
        <button type="button" className="button" onClick={close}>
          Cancel
        </button>
        <button type="button" className="button primary" onClick={removeAll}>
          Remove
        </button>
      </div>
    </Modal>
  )
}
