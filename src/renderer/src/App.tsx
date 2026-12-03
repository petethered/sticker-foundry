import { useEffect } from 'react'
import '@fontsource-variable/geist'
import './app.css'
import { DropZone } from './components/DropZone'
import { LayoutPanel } from './components/LayoutPanel'
import { MaterialPanel } from './components/MaterialPanel'
import { Preview } from './components/Preview'
import { PrintBar } from './components/PrintBar'
import { ProjectBar } from './components/ProjectBar'
import { RemoveSticker } from './components/RemoveSticker'
import { SheetPanel } from './components/SheetPanel'
import { StartScreen } from './components/StartScreen'
import { StickerList } from './components/StickerList'
import { StickerPanel } from './components/StickerPanel'
import { Icon } from './components/Icon'
import { UnsavedChanges } from './components/UnsavedChanges'
import { isUnsaved, useStore } from './store'

function App(): React.JSX.Element {
  const { addFiles, undo, redo, project, notice, setNotice, loadLibrary, openBytes } = useStore()
  const unlessUnsaved = useStore((s) => s.unlessUnsaved)
  const unsaved = useStore(isUnsaved)
  useEffect(() => {
    void loadLibrary()
    window.icolor.onOpenFiles((files) => void addFiles(files))
    window.icolor.onOpenProject(({ bytes, path }) => unlessUnsaved(() => openBytes(bytes, path)))
    window.icolor.onCloseRequest(() =>
      unlessUnsaved(
        () => window.icolor.answerClose(true),
        () => window.icolor.answerClose(false)
      )
    )
  }, [addFiles, loadLibrary, openBytes, unlessUnsaved])
  // The main process asks first on close only while this is true (and shows it in the close button).
  useEffect(() => window.icolor.setEdited(unsaved), [unsaved])
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z') return
      const t = e.target as HTMLElement
      if (t instanceof HTMLInputElement && ['text', 'number'].includes(t.type)) return
      e.preventDefault()
      if (e.shiftKey) redo()
      else undo()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [undo, redo])

  return (
    <div className="app">
      <aside className="sidebar">
        <ProjectBar />
        <header className="sidebar-head">
          <h1>
            Stickers
            {project.stickers.length > 0 && (
              <span className="count">{project.stickers.length}</span>
            )}
          </h1>
          <DropZone />
        </header>
        <div className="sidebar-scroll">
          <StickerList />
          <StickerPanel />
          {project.layoutMode === 'sheet' ? <SheetPanel /> : <LayoutPanel />}
          <MaterialPanel />
        </div>
      </aside>
      <main className="workspace">
        {notice && (
          <div className="notice" role="alert">
            <Icon name="warn" />
            <span className="notice-text">{notice}</span>
            <button
              type="button"
              className="icon-button"
              aria-label="Dismiss"
              onClick={() => setNotice(null)}
            >
              <Icon name="close" />
            </button>
          </div>
        )}
        {project.stickers.length === 0 ? (
          <div className="mat">
            <StartScreen />
          </div>
        ) : (
          <Preview />
        )}
        <PrintBar />
      </main>
      <UnsavedChanges />
      <RemoveSticker />
    </div>
  )
}

export default App
