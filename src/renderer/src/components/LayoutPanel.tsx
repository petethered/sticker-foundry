import { MAX_LENGTH_MM, MIN_LENGTH_MM } from '../../../core/printer/device'
import { inToMm, mmToIn } from '../../../core/units'
import { useStore } from '../store'
import { BackgroundRow } from './BackgroundRow'
import { Row, Section, Slider } from './fields'
import { mm } from '../copy'

const QUICK_LENGTHS_IN = [1, 2, 3, 4, 5, 6, 8, 12]

/** Free mode: spacing, label length and repeats. */
export function LayoutPanel(): React.JSX.Element {
  const { project, setPage, update, clearPins } = useStore()
  const page = project.page
  const fixed = page.length.mode === 'fixed' ? page.length.mm : null
  return (
    <Section title="Layout">
      <BackgroundRow />
      <Row label="Spacing">
        <Slider
          name="gapMm"
          value={page.gapMm}
          min={0}
          max={10}
          step={0.5}
          onChange={(v) => setPage({ gapMm: v })}
          format={mm}
        />
      </Row>
      <Row label="Label length">
        <select
          value={fixed === null ? 'auto' : String(fixed)}
          onChange={(e) =>
            setPage({
              length:
                e.target.value === 'auto'
                  ? { mode: 'auto' }
                  : { mode: 'fixed', mm: Number(e.target.value) }
            })
          }
        >
          <option value="auto">As short as fits</option>
          {QUICK_LENGTHS_IN.map((i) => (
            <option key={i} value={String(inToMm(i))}>
              {i} in
            </option>
          ))}
          {fixed !== null && !QUICK_LENGTHS_IN.some((i) => Math.abs(inToMm(i) - fixed) < 0.01) && (
            <option value={String(fixed)}>{mmToIn(fixed).toFixed(2)} in</option>
          )}
        </select>
        {fixed !== null && (
          <input
            type="number"
            aria-label="Label length in inches"
            min={mmToIn(MIN_LENGTH_MM)}
            max={mmToIn(MAX_LENGTH_MM)}
            step={0.25}
            value={Number(mmToIn(fixed).toFixed(2))}
            onChange={(e) => {
              const mmV = inToMm(Number(e.target.value))
              if (mmV >= MIN_LENGTH_MM && mmV <= MAX_LENGTH_MM)
                setPage({ length: { mode: 'fixed', mm: mmV } })
            }}
          />
        )}
      </Row>
      <Row label="Repeat the set">
        <input
          type="number"
          min={1}
          max={50}
          value={project.setRepeats}
          onChange={(e) =>
            update({ setRepeats: Math.max(1, Math.round(Number(e.target.value) || 1)) })
          }
        />
      </Row>
      {Object.keys(project.pins).length > 0 && (
        <button type="button" className="button small" onClick={clearPins}>
          Unpin all and lay out again
        </button>
      )}
    </Section>
  )
}
