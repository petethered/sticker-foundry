import { useEffect, useRef, useState } from 'react'
import { useStore } from '../store'
import { IMAGE_ACCEPT, IMAGE_FILE } from '../../../shared/images'
import type { DroppedFile } from '../../../shared/api'
import { imageSources, pastedName } from '../../../shared/webImage'
import { Icon } from './Icon'

async function readFiles(
  list: FileList | File[],
  rename = (f: File): string => f.name
): Promise<DroppedFile[]> {
  const files = [...list].filter((f) => f.type.startsWith('image/') || IMAGE_FILE.test(f.name))
  return Promise.all(
    files.map(async (f) => ({ name: rename(f), bytes: new Uint8Array(await f.arrayBuffer()) }))
  )
}

/** Drags that may carry an image: files from Finder, or a picture/link from a browser. */
const IMAGE_DRAG = ['Files', 'text/uri-list', 'text/html']

/**
 * Window-wide image drop and paste target, plus the "Add images" and "Add contact sheet" buttons
 * (each a hidden file input).
 */
export function DropZone(): React.JSX.Element {
  const addFiles = useStore((s) => s.addFiles)
  const addContactSheets = useStore((s) => s.addContactSheets)
  const setNotice = useStore((s) => s.setNotice)
  const [over, setOver] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const sheetInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    /**
     * Image files win; failing those (a browser drag or "Copy image address"), the image is
     * downloaded from the URL the data names. `quiet` skips the notice when nothing looked like
     * an image, so pasting ordinary text stays harmless.
     */
    const take = async (files: DroppedFile[], urls: string[], quiet: boolean): Promise<void> => {
      if (files.length) return addFiles(files)
      if (urls.length === 0) {
        if (!quiet)
          setNotice('That doesn’t look like an image. Drop a PNG, JPEG, WebP, GIF, BMP or HEIC.')
        return
      }
      let reason = ''
      for (const url of urls) {
        try {
          return await addFiles([await window.icolor.fetchImage(url)])
        } catch (e) {
          reason ||= (e instanceof Error ? e.message : String(e)).replace(
            /^Error invoking remote method '[^']+': (Error: )?/,
            ''
          )
        }
      }
      setNotice(`Could not add that image: ${reason}.`)
    }

    // DataTransfer empties once the event handler returns, so read its text up front.
    const urlsIn = (data: DataTransfer): string[] =>
      imageSources({
        html: data.getData('text/html'),
        uriList: data.getData('text/uri-list'),
        text: data.getData('text/plain')
      })

    let depth = 0
    const enter = (e: DragEvent): void => {
      if (!e.dataTransfer?.types.some((t) => IMAGE_DRAG.includes(t))) return
      depth++
      setOver(true)
    }
    const leave = (): void => {
      depth = Math.max(0, depth - 1)
      if (depth === 0) setOver(false)
    }
    const overFn = (e: DragEvent): void => e.preventDefault()
    const drop = (e: DragEvent): void => {
      e.preventDefault()
      depth = 0
      setOver(false)
      const data = e.dataTransfer
      if (!data) return
      const urls = urlsIn(data)
      void readFiles(data.files).then((files) => take(files, urls, false))
    }
    const paste = (e: ClipboardEvent): void => {
      const t = e.target
      if (
        t instanceof Element &&
        t.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]')
      )
        return
      const data = e.clipboardData
      if (!data) return
      e.preventDefault()
      const urls = urlsIn(data)
      void readFiles(data.files, (f) => pastedName(f.name, f.type)).then((files) =>
        take(files, urls, true)
      )
    }
    window.addEventListener('dragenter', enter)
    window.addEventListener('dragleave', leave)
    window.addEventListener('dragover', overFn)
    window.addEventListener('drop', drop)
    window.addEventListener('paste', paste)
    return () => {
      window.removeEventListener('dragenter', enter)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('dragover', overFn)
      window.removeEventListener('drop', drop)
      window.removeEventListener('paste', paste)
    }
  }, [addFiles, setNotice])

  return (
    <>
      <div className="add-buttons">
        <button type="button" className="button small" onClick={() => input.current?.click()}>
          <Icon name="plus" size={14} />
          Add images…
        </button>
        <button
          type="button"
          className="button small"
          title="One image with many stickers on it, each added as its own sticker"
          onClick={() => sheetInput.current?.click()}
        >
          <Icon name="plus" size={14} />
          Add contact sheet…
        </button>
      </div>
      <input
        ref={input}
        data-add-images
        type="file"
        accept={IMAGE_ACCEPT}
        multiple
        hidden
        onChange={(e) => {
          if (e.target.files) void readFiles(e.target.files).then(addFiles)
          e.target.value = ''
        }}
      />
      <input
        ref={sheetInput}
        data-add-contact-sheet
        type="file"
        accept={IMAGE_ACCEPT}
        multiple
        hidden
        onChange={(e) => {
          if (e.target.files) void readFiles(e.target.files).then(addContactSheets)
          e.target.value = ''
        }}
      />
      {over && (
        <div className="drop-overlay">
          <p className="drop-message">Drop images to make stickers</p>
        </div>
      )}
    </>
  )
}
