import { useState } from 'react'
import { copyMaterial } from '../../../core/materials'
import {
  ALIGN_LENGTHS_IN,
  alignmentLabel,
  solveAlignment,
  type AlignReading,
  type CircleId
} from '../../../core/printer/alignTarget'
import { ipcErrorText } from '../copy'
import { currentMaterial, useStore } from '../store'
import { Modal } from './Modal'

const CIRCLES: CircleId[] = [1, 2, 3]
const key = (L: number, id: number, side: 'top' | 'left'): string => `${L}-${id}-${side}`

/** How to read one circle: the top and left scales, with + and − marked as printed. */
function ReadingDiagram(): React.JSX.Element {
  return (
    <svg
      className="align-diagram"
      viewBox="0 0 160 120"
      role="img"
      aria-label="Read the top and left scales where the cut line crosses them"
    >
      <circle className="d-art" cx="90" cy="64" r="40" />
      <circle className="d-cut" cx="90" cy="64" r="44" />
      <line x1="90" y1="8" x2="90" y2="40" className="d-ink" strokeWidth="1.5" />
      {[-12, -6, 0, 6, 12].map((d) => (
        <line
          key={d}
          x1={d === 0 ? 80 : 85}
          y1={24 + d}
          x2={d === 0 ? 100 : 95}
          y2={24 + d}
          className="d-ink"
          strokeWidth="1.2"
        />
      ))}
      <text x="104" y="12" fontSize="11" className="d-ink-text">
        −
      </text>
      <text x="104" y="44" fontSize="11" className="d-ink-text">
        +
      </text>
      <line x1="34" y1="64" x2="66" y2="64" className="d-ink" strokeWidth="1.5" />
      {[-12, -6, 0, 6, 12].map((d) => (
        <line
          key={d}
          x1={50 + d}
          y1={d === 0 ? 54 : 59}
          x2={50 + d}
          y2={d === 0 ? 74 : 69}
          className="d-ink"
          strokeWidth="1.2"
        />
      ))}
      <text x="26" y="86" fontSize="11" className="d-ink-text">
        −
      </text>
      <text x="66" y="86" fontSize="11" className="d-ink-text">
        +
      </text>
      <text x="112" y="24" fontSize="9" className="d-soft-text">
        Top
      </text>
      <text x="22" y="54" fontSize="9" className="d-soft-text">
        Left
      </text>
    </svg>
  )
}

/** Prints the 2/4/6 in alignment labels, takes the scale readings, and saves the solved calibration. */
export function AlignmentTool({ onClose }: { onClose: () => void }): React.JSX.Element {
  const { project, library, queue, saveMaterial } = useStore()
  const material = currentMaterial(project, library)
  const [step, setStep] = useState<'print' | 'read' | 'result'>('print')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [values, setValues] = useState<Record<string, string>>({})

  const readings: AlignReading[] = ALIGN_LENGTHS_IN.flatMap((L) =>
    CIRCLES.map((id) => ({
      lengthIn: L,
      id,
      topMm: Number(values[key(L, id, 'top')] || 0),
      leftMm: Number(values[key(L, id, 'left')] || 0)
    }))
  )
  const invalid = readings.some(
    (r) =>
      !Number.isFinite(r.topMm) ||
      !Number.isFinite(r.leftMm) ||
      Math.abs(r.topMm) > 5 ||
      Math.abs(r.leftMm) > 5
  )
  const solved = solveAlignment(material.calibration, readings)

  const print = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      const targets = ALIGN_LENGTHS_IN.map((L) => alignmentLabel(L))
      await window.icolor.send({
        queue,
        labels: targets.map((t) => t.label),
        stickers: targets.flatMap((t) => [...t.stickers].map(([id, built]) => ({ id, built }))),
        material,
        project: { mode: 'print+cut', copies: 1, colorMode: 'material' }
      })
      setStep('read')
    } catch (e) {
      setError(ipcErrorText(e))
    } finally {
      setBusy(false)
    }
  }

  const save = (): void => {
    const base = material.builtIn ? copyMaterial(material, ', aligned') : material
    void saveMaterial({ ...base, calibration: solved, calibrated: true })
    onClose()
  }

  const c = material.calibration
  const rows: [string, string, string][] = [
    ['Across offset', `${c.offsetXmm.toFixed(2)} mm`, `${solved.offsetXmm.toFixed(2)} mm`],
    ['Across stretch', c.scaleX.toFixed(4), solved.scaleX.toFixed(4)],
    ['Along stretch', c.scaleY.toFixed(4), solved.scaleY.toFixed(4)],
    [
      'Along pivot (from label end)',
      `${c.anchorYmm.toFixed(1)} mm`,
      `${solved.anchorYmm.toFixed(1)} mm`
    ],
    ['Along offset', `${c.offsetYmm.toFixed(2)} mm`, `${solved.offsetYmm.toFixed(2)} mm`]
  ]

  return (
    <Modal titleId="align-title" onClose={onClose} wide>
      <h2 id="align-title">Cut alignment</h2>
      <p className="modal-sub">{material.name}</p>
      <ol className="steps" aria-label="Steps">
        {(['print', 'read', 'result'] as const).map((st, i) => (
          <li key={st} aria-current={step === st ? 'step' : undefined}>
            <span className="step-num">{i + 1}</span>
            {st === 'print'
              ? 'Print the test'
              : st === 'read'
                ? 'Read the scales'
                : 'Save the correction'}
          </li>
        ))}
      </ol>
      {step === 'print' && (
        <>
          <p>
            Load blank label stock, then print the test. It prints three labels, 2, 4 and 6 in long,
            each with grey circles 1, 2 and 3, and cuts around every circle. Each circle has mm
            scales crossing its edge, so you can read where the knife ran.
          </p>
          {!queue && (
            <p className="status error">Choose a printer in the bar at the bottom first.</p>
          )}
          {error && <p className="status error">{error}</p>}
          <div className="modal-actions">
            <button type="button" className="button" onClick={onClose}>
              Cancel
            </button>
            <button type="button" className="button" onClick={() => setStep('read')}>
              I already printed them
            </button>
            <button
              type="button"
              className="button primary"
              disabled={busy || !queue}
              onClick={() => void print()}
            >
              {busy ? 'Printing…' : 'Print test labels'}
            </button>
          </div>
        </>
      )}
      {step === 'read' && (
        <>
          <div className="align-howto">
            <ReadingDiagram />
            <p>
              For each circle, find where the cut line crosses the <strong>top</strong> scale and
              the <strong>left</strong> scale and type that number. 0 is the printed edge; leave it
              at 0 if the cut is right on it. The scales are marked + and −: on the top scale + is
              lower, on the left scale + is further right. Peeling the circle off can make the cut
              easier to see.
            </p>
          </div>
          <table className="align-table">
            <thead>
              <tr>
                <th />
                {CIRCLES.map((id) => (
                  <th key={id} colSpan={2}>
                    Circle {id}
                  </th>
                ))}
              </tr>
              <tr>
                <th />
                {CIRCLES.map((id) => [<th key={`${id}t`}>Top</th>, <th key={`${id}l`}>Left</th>])}
              </tr>
            </thead>
            <tbody>
              {ALIGN_LENGTHS_IN.map((L) => (
                <tr key={L}>
                  <th scope="row">{L} in label</th>
                  {CIRCLES.map((id) =>
                    (['top', 'left'] as const).map((side) => (
                      <td key={`${id}${side}`}>
                        <input
                          type="number"
                          step={0.25}
                          min={-5}
                          max={5}
                          placeholder="0"
                          aria-label={`${L} in label, circle ${id}, ${side} scale (mm)`}
                          data-reading={key(L, id, side)}
                          value={values[key(L, id, side)] ?? ''}
                          onChange={(e) =>
                            setValues((v) => ({ ...v, [key(L, id, side)]: e.target.value }))
                          }
                        />
                      </td>
                    ))
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          {invalid && (
            <p className="status error">Readings must be numbers between −5 and +5 mm.</p>
          )}
          <div className="modal-actions">
            <button type="button" className="button" onClick={() => setStep('print')}>
              Back
            </button>
            <button
              type="button"
              className="button primary"
              disabled={invalid}
              onClick={() => setStep('result')}
            >
              Work out the correction
            </button>
          </div>
        </>
      )}
      {step === 'result' && (
        <>
          <table className="cal-table">
            <thead>
              <tr>
                <th />
                <th>Now</th>
                <th>New</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(([name, now, next]) => (
                <tr key={name}>
                  <td>{name}</td>
                  <td>{now}</td>
                  <td>{next}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="note">
            Print the test again afterwards: with the new values, every reading should come back 0
            (within about 0.25 mm).
          </p>
          <div className="modal-actions">
            <button type="button" className="button" onClick={() => setStep('read')}>
              Back
            </button>
            <button type="button" className="button primary" onClick={save}>
              Save to {material.builtIn ? `a copy of ${material.name}` : material.name}
            </button>
          </div>
        </>
      )}
    </Modal>
  )
}
