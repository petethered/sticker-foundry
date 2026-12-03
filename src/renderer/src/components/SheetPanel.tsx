import { MAX_LENGTH_MM, MIN_LENGTH_MM } from '../../../core/printer/device'
import { inToMm, mmToIn } from '../../../core/units'
import { useStore } from '../store'
import { BackgroundRow } from './BackgroundRow'
import { Row, Section, Select } from './fields'

const QUICK_IN = [4, 6, 8, 12]

/** Sheet mode: one of each image on sheets of a chosen length. */
export function SheetPanel(): React.JSX.Element {
  const { project, setSheet, sheet, layout } = useStore()
  const sh = project.sheet
  const lengthIn = mmToIn(sh.lengthMm)
  return (
    <Section title="Sticker sheets">
      <BackgroundRow />
      <Row label="Sheet length">
        <span className="chips">
          {QUICK_IN.map((i) => (
            <button
              key={i}
              type="button"
              className="chip"
              aria-pressed={Math.abs(lengthIn - i) < 0.01}
              onClick={() => setSheet({ lengthMm: inToMm(i) })}
            >
              {i} in
            </button>
          ))}
        </span>
        <input
          type="number"
          aria-label="Custom sheet length in inches"
          min={mmToIn(MIN_LENGTH_MM)}
          max={mmToIn(MAX_LENGTH_MM)}
          step={0.25}
          value={Number(lengthIn.toFixed(2))}
          onChange={(e) => {
            const v = Number(e.target.value)
            if (inToMm(v) >= MIN_LENGTH_MM && inToMm(v) <= MAX_LENGTH_MM)
              setSheet({ lengthMm: inToMm(v) })
          }}
        />
        <span className="unit">in</span>
      </Row>
      <Row label="Sticker size">
        <Select
          value={sh.sizing}
          options={[
            ['auto', 'As big as fits'],
            ['fixed', 'Each sticker’s own height']
          ]}
          onChange={(v) => setSheet({ sizing: v })}
        />
      </Row>
      {sh.sizing === 'auto' && (
        <Row label="Smallest size">
          <input
            type="number"
            min={0.25}
            max={6}
            step={0.05}
            value={Number(mmToIn(sh.minSizeMm).toFixed(2))}
            onChange={(e) =>
              setSheet({ minSizeMm: inToMm(Math.max(0.25, Number(e.target.value))) })
            }
          />
          <span className="unit">in</span>
        </Row>
      )}
      <Row label="Rotation">
        <input
          type="checkbox"
          checked={sh.allowRotate}
          onChange={(e) => setSheet({ allowRotate: e.target.checked })}
        />
        <span>Allow turning stickers sideways</span>
      </Row>
      <Row label="Fill">
        <input
          type="checkbox"
          checked={sh.repeatToFill}
          onChange={(e) => setSheet({ repeatToFill: e.target.checked })}
        />
        <span>Repeat stickers to fill each sheet</span>
      </Row>
      <p className="readout">
        {sheet?.sizeMm ? `Stickers about ${mmToIn(sheet.sizeMm).toFixed(1)} in, ` : ''}
        {layout.labels.length} {layout.labels.length === 1 ? 'sheet' : 'sheets'}
      </p>
    </Section>
  )
}
