import { useEffect, useState } from 'react'
import { useStore } from '../store'
import { Icon } from './Icon'

/** Shown on the mat while the project is empty: a die-cut drop target, and recent projects. */
export function StartScreen(): React.JSX.Element {
  const [recent, setRecent] = useState<string[]>([])
  const openBytes = useStore((s) => s.openBytes)
  const setNotice = useStore((s) => s.setNotice)
  const unlessUnsaved = useStore((s) => s.unlessUnsaved)
  useEffect(
    () =>
      void window.icolor
        .recent()
        .then(setRecent)
        .catch(() => setRecent([])),
    []
  )
  return (
    <div className="start">
      <div className="start-target">
        <svg
          className="start-cut"
          viewBox="0 0 400 220"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <rect x="3" y="3" width="394" height="214" rx="34" pathLength="100" />
        </svg>
        <p className="start-lead">Drop or paste images here to make stickers</p>
        <p className="start-sub">
          Transparent PNGs work best. Mockups with a white border and shadow are cleaned up for you.
        </p>
      </div>
      {recent.length > 0 && (
        <section className="recent-block" aria-labelledby="recent-title">
          <h2 id="recent-title">Recent projects</h2>
          <ul className="recent">
            {recent.map((p) => (
              <li key={p}>
                <button
                  type="button"
                  className="recent-item"
                  title={p}
                  onClick={() =>
                    unlessUnsaved(
                      () =>
                        void window.icolor
                          .openRecent(p)
                          .then((b) => openBytes(b, p))
                          .catch((e: unknown) =>
                            setNotice(
                              `Could not open ${p}: ${e instanceof Error ? e.message : String(e)}`
                            )
                          )
                    )
                  }
                >
                  <Icon name="file" />
                  <span className="recent-name">{p.split('/').pop()}</span>
                  <span className="recent-path">{p.split('/').slice(-3, -1).join('/')}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
