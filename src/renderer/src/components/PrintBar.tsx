import { useEffect, useRef, useState } from 'react'
import type { QueueInfo } from '../../../shared/api'
import type { Project } from '../../../core/project/schema'
import { backgroundOf, currentMaterial, useStore } from '../store'
import { ipcErrorText } from '../copy'
import { usePieces } from '../pieces'
import { Select } from './fields'
import { Icon } from './Icon'

/** Each job mode: its name in the Job menu, and the send button's label. */
const MODES: Record<Project['mode'], { option: string; action: string }> = {
  'print+cut': { option: 'Print and cut', action: 'Print and cut' },
  print: { option: 'Print only', action: 'Print' },
  cut: { option: 'Cut only', action: 'Cut' }
}
const MODE_OPTIONS = Object.entries(MODES).map(([k, m]) => [k, m.option]) as [
  Project['mode'],
  string
][]

/** Keeps --dock-h on the workspace equal to the dock's height, so the mat can scroll its last label clear of it. */
function useDockHeight(): React.RefObject<HTMLElement | null> {
  const ref = useRef<HTMLElement>(null)
  useEffect(() => {
    const el = ref.current
    const host = el?.parentElement
    if (!el || !host) return
    const ro = new ResizeObserver(() => host.style.setProperty('--dock-h', `${el.offsetHeight}px`))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return ref
}

/** Mode, copies, printer queue, the send button, and the queue's status. */
export function PrintBar(): React.JSX.Element {
  const { project, layout, update, built, queue, setQueue, library, images } = useStore()
  const pieces = usePieces()
  const [queues, setQueues] = useState<QueueInfo[] | null>(null)
  const [status, setStatus] = useState<{ state: string; message: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null)
  const dock = useDockHeight()

  useEffect(() => {
    window.icolor
      .queues()
      .then((q) => {
        setQueues(q)
        const enabled = q.filter((x) => x.enabled)
        if (!useStore.getState().queue) setQueue(enabled[0]?.name ?? q[0]?.name ?? '')
      })
      .catch(() => setQueues([]))
  }, [setQueue])

  useEffect(() => {
    if (!queue) return
    let alive = true
    const poll = (): void =>
      void window.icolor
        .queueState(queue)
        .then((s) => alive && setStatus(s))
        .catch(() => alive && setStatus(null))
    poll()
    const t = setInterval(poll, 5000)
    return () => {
      alive = false
      clearInterval(t)
    }
  }, [queue])

  const building = [...built.values()].some((b) => b.status === 'building')
  const failed = project.stickers.filter((s) => built.get(s.id)?.status === 'error').length
  const blocked = !queue
    ? 'Choose a printer first.'
    : building
      ? 'Stickers are still being prepared.'
      : layout.labels.length === 0
        ? 'Add images to print.'
        : layout.unplaceable.length > 0
          ? 'Some stickers don’t fit; resize them first.'
          : failed > 0
            ? `${failed} sticker${failed === 1 ? '' : 's'} could not be prepared; remove or fix ${failed === 1 ? 'it' : 'them'} first.`
            : null
  const send = async (): Promise<void> => {
    setBusy(true)
    setResult(null)
    try {
      const used = new Set(layout.labels.flatMap((l) => l.placed.map((p) => p.stickerId)))
      const stickers = [...used].map((id) => ({ id, built: pieces.get(id)! }))
      const r = await window.icolor.send({
        queue,
        labels: layout.labels,
        stickers,
        material: currentMaterial(project, library),
        project: { mode: project.mode, copies: project.copies, colorMode: project.colorMode },
        background: backgroundOf(project, images)
      })
      const n = layout.labels.length * project.copies
      setResult({
        ok: true,
        text: `Sent ${n} label${n === 1 ? '' : 's'} to ${queue} (${r.jobs.length} jobs).`
      })
    } catch (e) {
      setResult({
        ok: false,
        text: `${ipcErrorText(e)}${status?.message ? ` Printer says: ${status.message}` : ''}`
      })
    } finally {
      setBusy(false)
    }
  }

  const printerText = !status
    ? null
    : status.state === 'unknown'
      ? 'Printer status unavailable'
      : `Printer ${status.state === 'disabled' ? 'paused (resume it in System Settings → Printers)' : status.state}${status.message ? `: ${status.message}` : ''}`

  return (
    <footer className="print-bar" ref={dock}>
      <div className="dock">
        <div className="print-controls">
          <label className="dock-field">
            <span className="dock-label">Job</span>
            <Select
              value={project.mode}
              options={MODE_OPTIONS}
              onChange={(v) => update({ mode: v })}
            />
          </label>
          <label className="dock-field">
            <span className="dock-label">Copies</span>
            <input
              type="number"
              min={1}
              max={99}
              value={project.copies}
              onChange={(e) =>
                update({ copies: Math.max(1, Math.round(Number(e.target.value) || 1)) })
              }
            />
          </label>
          <label className="dock-field printer">
            <span className="dock-label">Printer</span>
            {queues && queues.length > 0 ? (
              <select aria-label="Printer" value={queue} onChange={(e) => setQueue(e.target.value)}>
                {queues.map((q) => (
                  <option key={q.name} value={q.name}>
                    {q.name}
                    {q.enabled ? '' : ' (paused)'}
                  </option>
                ))}
              </select>
            ) : (
              <span className="status">
                {queues
                  ? 'No iColor 250 on this Mac. You can still make and save stickers.'
                  : 'Looking for the printer…'}
              </span>
            )}
          </label>
        </div>
        <button
          type="button"
          className="send"
          data-send
          disabled={busy || blocked !== null}
          title={blocked ?? undefined}
          onClick={() => void send()}
        >
          <span>{busy ? 'Sending…' : MODES[project.mode].action}</span>
          <span className="send-mark" aria-hidden="true">
            <Icon name="cut" size={16} />
          </span>
        </button>
      </div>
      <div className="print-status" aria-live="polite">
        {result && <span className={result.ok ? 'status ok' : 'status error'}>{result.text}</span>}
        {!result && blocked && queue && <span className="status">{blocked}</span>}
        {!result && !blocked && printerText && (
          <span className={status?.state === 'disabled' ? 'status error' : 'status'}>
            {printerText}
          </span>
        )}
      </div>
    </footer>
  )
}
