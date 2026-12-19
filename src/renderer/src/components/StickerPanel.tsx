import { useState } from 'react'
import { fillCount, fullWidthArtHeight } from '../../../core/layout/pack'
import type { StickerSettings } from '../../../core/sticker'
import { footprintOf, sheetPicksSize, useStore } from '../store'
import { inToMm, mmToIn } from '../../../core/units'
import { Row, Section, Select, Slider } from './fields'
import { mm } from '../copy'
import { Icon } from './Icon'
import { turnDeg } from '../../../core/image/rotate'

const toHex = (rgb: [number, number, number]): string =>
  '#' + rgb.map((v) => v.toString(16).padStart(2, '0')).join('')
const fromHex = (hex: string): [number, number, number] =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]

/** Settings for the selected sticker, or for all of them. */
export function StickerPanel(): React.JSX.Element | null {
  const { project, selected, built, updateSettings, setQty } = useStore()
  const [scope, setScope] = useState<'one' | 'all'>('one')
  const [unit, setUnit] = useState<'mm' | 'in'>('mm')
  const sticker = project.stickers.find((s) => s.id === selected) ?? project.stickers[0]
  if (!sticker) return null
  const s = sticker.settings
  const target = scope === 'all' ? 'all' : sticker.id
  const set = (partial: Partial<StickerSettings>): void => updateSettings(target, partial)
  const b = built.get(sticker.id)
  const first = b?.status === 'ok' ? b.pieces[0] : undefined
  const sizedBySheet = sheetPicksSize(project)
  const height = unit === 'mm' ? s.heightMm : mmToIn(s.heightMm)

  return (
    <Section title={scope === 'all' ? 'All stickers' : sticker.name}>
      <div className="segmented wide" role="group" aria-label="Apply settings to">
        <button type="button" aria-pressed={scope === 'one'} onClick={() => setScope('one')}>
          This sticker
        </button>
        <button type="button" aria-pressed={scope === 'all'} onClick={() => setScope('all')}>
          All stickers
        </button>
      </div>
      <Row
        label="Art height"
        hint={
          sizedBySheet
            ? 'Sticker sheets size stickers automatically.'
            : 'The image itself; the rim and bleed add to it.'
        }
      >
        <input
          type="number"
          data-setting="heightMm"
          min={unit === 'mm' ? 5 : 0.2}
          step={unit === 'mm' ? 1 : 0.05}
          value={Number(height.toFixed(unit === 'mm' ? 1 : 2))}
          disabled={sizedBySheet}
          onChange={(e) => {
            const v = Number(e.target.value)
            if (v > 0) set({ heightMm: unit === 'mm' ? v : inToMm(v) })
          }}
        />
        <Select
          value={unit}
          options={[
            ['mm', 'mm'],
            ['in', 'in']
          ]}
          onChange={setUnit}
        />
      </Row>
      {first && b?.status === 'ok' && b.pieces.length === 1 && !sizedBySheet && (
        <button
          type="button"
          className="button small"
          title="Sizes the sticker, rim included, to 90% of the label width"
          onClick={() =>
            updateSettings(sticker.id, {
              heightMm:
                Math.floor(
                  fullWidthArtHeight(
                    s.heightMm,
                    { wMm: first.widthMm, hMm: first.heightMm },
                    s.rimMm + s.bleedMm,
                    project.page
                  ) * 10
                ) / 10
            })
          }
        >
          Full Width
        </button>
      )}
      {scope === 'one' && project.stickers.length > 1 && !sizedBySheet && (
        <button
          type="button"
          className="button small"
          onClick={() => updateSettings('all', { heightMm: s.heightMm })}
        >
          Make all this height
        </button>
      )}
      <Row
        label="Rotation"
        hint="Turns the art itself, at the same size. Layouts keep it this way up. Rotate on the label turns one copy."
      >
        <Slider
          name="rotationDeg"
          value={s.rotationDeg}
          min={-180}
          max={180}
          step={1}
          onChange={(v) => set({ rotationDeg: v, turnLocked: true })}
          format={(v) => `${v}°`}
        />
      </Row>
      <div className="button-row">
        <button
          type="button"
          className="button small"
          aria-label="Turn left 90°"
          onClick={() => set({ rotationDeg: turnDeg(s.rotationDeg, -90), turnLocked: true })}
        >
          <Icon name="rotate-left" size={14} />
          Turn left
        </button>
        <button
          type="button"
          className="button small"
          aria-label="Turn right 90°"
          onClick={() => set({ rotationDeg: turnDeg(s.rotationDeg, 90), turnLocked: true })}
        >
          <Icon name="rotate" size={14} />
          Turn right
        </button>
      </div>
      <Row label="Rim">
        <Slider
          name="rimMm"
          value={s.rimMm}
          min={0}
          max={6}
          step={0.25}
          onChange={(v) => set({ rimMm: v })}
          format={mm}
        />
      </Row>
      <Row label="Rim color">
        <Select
          value={s.rimFill.kind}
          options={[
            ['white', 'White'],
            ['color', 'Color'],
            ['extend', 'Extend the edge']
          ]}
          onChange={(k) =>
            set({
              rimFill:
                k === 'color'
                  ? {
                      kind: 'color',
                      rgb: s.rimFill.kind === 'color' ? s.rimFill.rgb : [255, 255, 255]
                    }
                  : { kind: k }
            })
          }
        />
        {s.rimFill.kind === 'color' && (
          <input
            type="color"
            aria-label="Rim color"
            value={toHex(s.rimFill.rgb)}
            onChange={(e) => set({ rimFill: { kind: 'color', rgb: fromHex(e.target.value) } })}
          />
        )}
      </Row>
      <Row label="Bleed">
        <Slider
          name="bleedMm"
          value={s.bleedMm}
          min={0}
          max={2}
          step={0.25}
          onChange={(v) => set({ bleedMm: v })}
          format={mm}
        />
      </Row>
      <Row label="Shape">
        <Select
          value={s.shape}
          options={[
            ['trace', 'Follow the art'],
            ['circle', 'Circle'],
            ['roundrect', 'Rounded rectangle'],
            ['square', 'Square']
          ]}
          onChange={(v) => set({ shape: v })}
        />
      </Row>
      <Row label="Smoothing">
        <Slider
          name="smoothing"
          value={s.smoothing}
          min={0}
          max={1}
          step={0.05}
          onChange={(v) => set({ smoothing: v })}
          format={(v) => `${Math.round(v * 100)}%`}
        />
      </Row>
      <Row label="Corners">
        <Select
          value={s.corners}
          options={[
            ['rounded', 'Rounded'],
            ['sharp', 'Sharp']
          ]}
          onChange={(v) => set({ corners: v })}
        />
      </Row>
      <Row
        label="Pieces"
        hint={
          project.layoutMode === 'sheet'
            ? 'Sticker sheets keep each image as one sticker.'
            : undefined
        }
      >
        <Select
          value={project.layoutMode === 'sheet' ? 'join' : s.pieces}
          disabled={project.layoutMode === 'sheet'}
          options={[
            ['join', 'Join into one sticker'],
            ['separate', 'Cut each piece separately']
          ]}
          onChange={(v) => set({ pieces: v })}
        />
      </Row>
      <Row label="Holes">
        <Select
          value={s.fillHoles ? 'fill' : 'cut'}
          options={[
            ['fill', 'Fill holes with the rim'],
            ['cut', 'Leave holes unprinted']
          ]}
          onChange={(v) => set({ fillHoles: v === 'fill' })}
        />
      </Row>
      <Row label="Background">
        <Select
          value={s.background}
          options={[
            ['auto', 'Remove if the image has none'],
            ['on', 'Always remove'],
            ['off', 'Keep']
          ]}
          onChange={(v) => set({ background: v })}
        />
      </Row>
      <Row label="Old border">
        <Select
          value={s.peel}
          options={[
            ['auto', 'Remove if found'],
            ['off', 'Keep']
          ]}
          onChange={(v) => set({ peel: v })}
        />
      </Row>
      <Row label="Edge">
        <Slider
          name="alphaThreshold"
          value={s.alphaThreshold}
          min={1}
          max={254}
          step={1}
          onChange={(v) => set({ alphaThreshold: v })}
          format={(v) => `${Math.round((v / 255) * 100)}%`}
        />
      </Row>
      <Row label="Specks" hint={first ? `${first.removedSpecks} removed` : undefined}>
        <Slider
          name="speckMinAreaMm2"
          value={s.speckMinAreaMm2}
          min={0}
          max={10}
          step={0.25}
          onChange={(v) => set({ speckMinAreaMm2: v })}
          format={(v) => `${v.toFixed(2)} mm²`}
        />
      </Row>
      <Row
        label="Tiny pieces"
        hint={`Stray stars and dots${first && s.dropTinyPieces ? `; ${first.droppedPieces} left out` : ''}.`}
      >
        <input
          type="checkbox"
          data-setting="dropTinyPieces"
          checked={s.dropTinyPieces}
          onChange={(e) => set({ dropTinyPieces: e.target.checked })}
        />
        <span>Leave out tiny pieces far from the art</span>
      </Row>
      {first && project.layoutMode === 'free' && (
        <button
          type="button"
          className="button small"
          onClick={() =>
            setQty(
              sticker.id,
              Math.max(
                1,
                fillCount(
                  {
                    wMm: first.widthMm,
                    hMm: first.heightMm,
                    shape: footprintOf(first),
                    fixedTurn: s.turnLocked
                  },
                  project.page
                )
              )
            )
          }
        >
          Fill a label with this sticker
        </button>
      )}
    </Section>
  )
}
