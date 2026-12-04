import { useState } from 'react'
import { copyMaterial, isUncalibrated, type Material } from '../../../core/materials'
import type { Project } from '../../../core/project/schema'
import { allMaterials, currentMaterial, useStore } from '../store'
import { untestedKnife } from '../../../core/printer/cutjob'
import { AlignmentTool } from './AlignmentTool'
import { Icon } from './Icon'
import { Row, Section, Select, Slider } from './fields'

const COLOR_MODES: [Project['colorMode'], string][] = [
  ['BestForPhotos', 'Vivid photos (old driver default)'],
  ['BestForGraphics', 'Vivid graphics'],
  ['material', 'Match the material'],
  ['LinearTable', 'None']
]

/** Material (paper, ink, cut settings, calibration), color mode and print quality. */
export function MaterialPanel(): React.JSX.Element {
  const { project, library, update, saveMaterial } = useStore()
  const m = currentMaterial(project, library)
  const [aligning, setAligning] = useState(false)
  /** Built-in materials are read-only: the first edit makes the user's own copy. */
  const edit = (partial: Partial<Material>): void =>
    void saveMaterial({ ...(m.builtIn ? copyMaterial(m, ', edited') : m), ...partial })
  return (
    <Section title="Material" open={false}>
      <Row label="Material">
        <Select
          name="material"
          value={m.id}
          options={allMaterials(project, library).map((x) => [x.id, x.name] as [string, string])}
          onChange={(id) => update({ materialId: id })}
        />
      </Row>
      {isUncalibrated(m) && (
        <p className="chip-note">Not aligned yet: run Cut alignment once on this material.</p>
      )}
      {!m.builtIn && (
        <Row label="Name">
          <input type="text" value={m.name} onChange={(e) => edit({ name: e.target.value })} />
        </Row>
      )}
      <Row label="Color">
        <Select
          value={project.colorMode}
          options={COLOR_MODES}
          onChange={(v) => update({ colorMode: v })}
        />
      </Row>
      <Row label="Quality">
        <Select
          value={String(m.quality)}
          options={[
            ['1', 'Draft'],
            ['2', 'Normal'],
            ['3', 'High'],
            ['4', 'Best']
          ]}
          onChange={(v) => edit({ quality: Number(v) as Material['quality'] })}
        />
      </Row>
      <Row label="Saturation">
        <Slider
          name="saturation"
          value={m.saturation}
          min={60}
          max={100}
          step={1}
          onChange={(v) => edit({ saturation: v })}
          format={(v) => String(v)}
        />
      </Row>
      <Row label="Knife force">
        <input
          type="number"
          min={1}
          max={60}
          value={m.cut.force}
          onChange={(e) =>
            edit({
              cut: {
                ...m.cut,
                force: Math.min(60, Math.max(1, Math.round(Number(e.target.value)) || m.cut.force))
              }
            })
          }
        />
      </Row>
      <Row label="Cut speed">
        <input
          type="number"
          min={1}
          max={60}
          value={m.cut.speed}
          onChange={(e) =>
            edit({
              cut: {
                ...m.cut,
                speed: Math.min(60, Math.max(1, Math.round(Number(e.target.value)) || m.cut.speed))
              }
            })
          }
        />
      </Row>
      {untestedKnife(m.cut).length > 0 && (
        <p className="note warn" data-untested-knife>
          <Icon name="warn" size={12} />
          Only force 10 and speeds 20 have been tested on this printer. Too much force can cut
          through the backing or wear the cutting strip, so try one small cut first.
        </p>
      )}
      <div className="button-row">
        <button
          type="button"
          className="button small"
          onClick={() => void saveMaterial(copyMaterial(m, 'copy'))}
        >
          Duplicate
        </button>
        <button type="button" className="button small" onClick={() => setAligning(true)}>
          Cut alignment…
        </button>
      </div>
      {aligning && <AlignmentTool onClose={() => setAligning(false)} />}
    </Section>
  )
}
