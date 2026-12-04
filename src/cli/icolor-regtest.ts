/**
 * icolor-regtest: print and cut the A/B/C registration target on a label of any length, to see
 * how print/cut registration changes with label length.
 *   npm run icolor-regtest -- --length-in 2 [--calibration none|default] [--queue name] [--send] [--out dir]
 * After peeling, report per square which side color still shows on, and how wide.
 */
import { SEND_OPTIONS, shouldSend } from './sendGate'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { PRESETS } from '../core/materials'
import { DEFAULT_CALIBRATION, IDENTITY_CALIBRATION } from '../core/printer/calibration'
import { calibrationTarget, RING_COLORS, ringTarget } from '../core/printer/calTarget'
import { buildCutJob } from '../core/printer/cutjob'
import { MAX_LENGTH_MM, PRINTABLE_WIDTH_MM } from '../core/printer/device'
import { buildLabelPdf, labelCutPaths } from '../core/render/labelPdf'
import { inToMm } from '../core/units'
import { findQueues, submitPdf, submitRaw } from '../main/cups'
import { sendLabels } from '../main/jobs'
import { log } from './log'

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      'length-in': { type: 'string', default: '4' },
      calibration: { type: 'string', default: 'none' },
      pattern: { type: 'string', default: 'rings' },
      queue: { type: 'string' },
      ...SEND_OPTIONS,
      out: { type: 'string', default: '.' }
    }
  })
  const lengthMm = inToMm(Number(values['length-in']))
  if (!(lengthMm >= 50.8 && lengthMm <= MAX_LENGTH_MM))
    throw new Error('--length-in must be 2 to 12 (the target needs 2 in)')
  if (values.calibration !== 'none' && values.calibration !== 'default')
    throw new Error('--calibration must be none or default')
  const cal = values.calibration === 'none' ? IDENTITY_CALIBRATION : DEFAULT_CALIBRATION
  const material = { ...PRESETS[0], calibration: cal }
  if (values.pattern !== 'rings' && values.pattern !== 'squares')
    throw new Error('--pattern must be rings or squares')
  const t = values.pattern === 'rings' ? ringTarget(lengthMm) : calibrationTarget(lengthMm)
  log.step(
    `target: ${values['length-in']} in label (${lengthMm.toFixed(2)} mm), calibration ${values.calibration} (X offset ${cal.offsetXmm} mm, Y stretch ${cal.scaleY} pivoting ${cal.anchorYmm} mm before the end)`
  )
  for (const s of t.squares)
    log.step(`  square ${s.id} at x ${s.xMm} mm, y ${s.yMm} mm, ${s.sizeMm} mm wide`)
  if (values.pattern === 'rings') {
    log.step(
      `  rings outward from the cut line, 0.5 mm each: ${RING_COLORS.outside.map((c) => c.name).join(', ')}`
    )
    log.step(
      `  rings inward from the cut line, 0.5 mm each: ${RING_COLORS.inside.map((c) => c.name).join(', ')}`
    )
  }

  let queue = values.queue ?? ''
  let jobs: string[] = []
  if (!shouldSend(values)) {
    const pdf = await buildLabelPdf(t.label, t.stickers)
    const cut = buildCutJob(
      labelCutPaths(t.label, t.stickers),
      { lengthMm, widthMm: PRINTABLE_WIDTH_MM },
      material.cut,
      cal
    )
    writeFileSync(join(values.out!, 'regtest-label.pdf'), pdf)
    writeFileSync(join(values.out!, 'regtest-cut.prn'), cut)
    log.ok(
      `wrote regtest-label.pdf (${pdf.length} bytes) and regtest-cut.prn (${cut.length} bytes) to ${values.out} (not sent)`
    )
  } else {
    if (!queue) {
      const enabled = (await findQueues()).filter((q) => q.enabled)
      log.step(
        `found ${enabled.length} enabled iColor queue(s): ${enabled.map((q) => q.name).join(', ') || 'none'}`
      )
      if (enabled.length !== 1) throw new Error('pick a queue with --queue')
      queue = enabled[0].name
    }
    jobs = (
      await sendLabels(
        queue,
        [t.label],
        t.stickers,
        material,
        { mode: 'print+cut', copies: 1, colorMode: 'material' },
        {
          submitPdf: (q, pdf, title, opts) => submitPdf(q, pdf, title, opts),
          submitRaw: (q, bytes, title) => submitRaw(q, bytes, title),
          log: (m) => log.step(m)
        }
      )
    ).jobs
    log.ok(`sent ${jobs.length} jobs: ${jobs.join(', ')}`)
  }
  log.summary([
    `queue: ${queue || '(dry run)'}`,
    `label: ${values['length-in']} in (${lengthMm.toFixed(2)} mm), calibration: ${values.calibration}`,
    `pattern: ${values.pattern}; squares: ${t.squares.map((s) => `${s.id}@${s.xMm},${s.yMm}`).join(' ')}`,
    `jobs: ${jobs.join(', ') || 'none (dry run)'}`,
    'report per square: where color still shows after peeling (above/below/left/right/none) and how wide (mm)'
  ])
}

main().catch((e: unknown) => {
  const msg = e instanceof Error ? e.message : String(e)
  log.error(msg)
  log.summary([`error: ${msg}`])
  process.exit(1)
})
