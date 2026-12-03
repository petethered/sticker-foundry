import mark from '../../../../build/icon-src/icon.svg'
import { useStore } from '../store'
import { Icon } from './Icon'

/** The app mark, the open project, New / Open / Save / Save As, and the Free / Sheet switch. */
export function ProjectBar(): React.JSX.Element {
  const { project, update, newProject, openBytes, save, path, unlessUnsaved } = useStore()
  const open = (): void =>
    unlessUnsaved(
      () =>
        void window.icolor.openProject().then((r) => {
          if (r) openBytes(r.bytes, r.path)
        })
    )
  return (
    <div className="project-bar">
      <div className="brand">
        <img src={mark} alt="" width={28} height={28} />
        <div className="brand-text">
          <p className="brand-name">Sticker Foundry</p>
          <p className="project-name" title={path ?? undefined}>
            {path ? path.split('/').pop() : 'Untitled project'}
          </p>
        </div>
      </div>
      <div className="project-actions">
        <button type="button" className="tool-button" onClick={() => unlessUnsaved(newProject)}>
          <Icon name="file" />
          New
        </button>
        <button type="button" className="tool-button" onClick={open}>
          <Icon name="folder" />
          Open…
        </button>
        <button type="button" className="tool-button" onClick={() => void save()}>
          <Icon name="save" />
          Save
        </button>
        <button type="button" className="tool-button" onClick={() => void save(true)}>
          Save As…
        </button>
      </div>
      <div className="segmented wide" role="group" aria-label="Layout mode">
        <button
          type="button"
          aria-pressed={project.layoutMode === 'free'}
          onClick={() => update({ layoutMode: 'free' })}
        >
          Free layout
        </button>
        <button
          type="button"
          aria-pressed={project.layoutMode === 'sheet'}
          onClick={() => update({ layoutMode: 'sheet' })}
        >
          Sticker sheets
        </button>
      </div>
    </div>
  )
}
