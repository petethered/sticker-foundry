import { useStore } from '../store'
import { Modal } from './Modal'

/** Asks before New, Open or closing throws away unsaved work. */
export function UnsavedChanges(): React.JSX.Element | null {
  const pending = useStore((s) => s.pendingDiscard)
  const path = useStore((s) => s.path)
  const resolve = useStore((s) => s.resolveDiscard)
  if (!pending) return null
  const name = path ? `“${path.split('/').pop()}”` : 'this project'
  return (
    <Modal titleId="unsaved-title" onClose={() => void resolve('cancel')}>
      <h2 id="unsaved-title">Save changes to {name}?</h2>
      <p>Your changes will be lost if you don’t save them.</p>
      <div className="modal-actions">
        <button type="button" className="button" onClick={() => void resolve('discard')}>
          Don’t save
        </button>
        <span className="modal-actions-gap" />
        <button type="button" className="button" onClick={() => void resolve('cancel')}>
          Cancel
        </button>
        <button type="button" className="button primary" onClick={() => void resolve('save')}>
          Save
        </button>
      </div>
    </Modal>
  )
}
