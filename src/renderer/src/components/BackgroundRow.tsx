import { useRef } from 'react'
import { IMAGE_ACCEPT } from '../../../shared/images'
import { BACKGROUND_BLEED_MM, useStore } from '../store'
import { Row } from './fields'

/** Picks the image printed across every label, behind the stickers. */
export function BackgroundRow(): React.JSX.Element {
  const background = useStore((s) => s.project.background)
  const setBackground = useStore((s) => s.setBackground)
  const input = useRef<HTMLInputElement>(null)
  return (
    <Row
      label="Background"
      hint={
        background
          ? `${background.name}, scaled to cover each label. Sticker rims run at least ${BACKGROUND_BLEED_MM} mm past the cut.`
          : 'An image printed across the whole label, behind the stickers.'
      }
    >
      <button type="button" className="button small" onClick={() => input.current?.click()}>
        {background ? 'Change…' : 'Choose image…'}
      </button>
      {background && (
        <button type="button" className="button small" onClick={() => void setBackground(null)}>
          Remove
        </button>
      )}
      <input
        ref={input}
        type="file"
        data-background-image
        accept={IMAGE_ACCEPT}
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) await setBackground({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })
        }}
      />
    </Row>
  )
}
