import { useStore } from '../store'
import { Modal } from './Modal'

/**
 * Asks before removing a sticker. Opened by Backspace / Delete or Stickers → Remove (see
 * shortcuts.ts).
 */
export function RemoveSticker(): React.JSX.Element | null {
  const asking = useStore((s) => s.removing)
  const askRemove = useStore((s) => s.askRemove)
  const stickers = useStore((s) => s.project.stickers)
  const freeMode = useStore((s) => s.project.layoutMode === 'free')
  const removeSticker = useStore((s) => s.removeSticker)
  const setQty = useStore((s) => s.setQty)
  const sticker = stickers.find((s) => s.id === asking)

  const close = (): void => askRemove(null)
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
