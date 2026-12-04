/**
 * send-sample: builds three disc stickers, lays them out on one label and sends print + cut.
 *   npm run send-sample -- [--queue name] [--send] [--out dir]
 * Without --send it only writes sample-label.pdf and sample-cut.prn to --out (default: current directory).
 */
import { SEND_OPTIONS, shouldSend } from './sendGate'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { DEFAULT_PAGE, packLabels } from '../core/layout/pack'
import { PRESETS } from '../core/materials'
import { buildCutJob } from '../core/printer/cutjob'
import { PRINTABLE_WIDTH_MM } from '../core/printer/device'
import { buildLabelPdf, labelCutPaths } from '../core/render/labelPdf'
import { buildStickers, DEFAULT_SETTINGS, type BuiltSticker } from '../core/sticker'
import type { Rgba } from '../core/types'
import { findQueues, submitPdf, submitRaw } from '../main/cups'
import { sendLabels } from '../main/jobs'
import { log } from './log'

/** A colored disc with a dark outline on a transparent 300 px canvas. */
function discArt(rgb: [number, number, number]): Rgba {
  const n = 300,
    img: Rgba = { width: n, height: n, data: new Uint8ClampedArray(n * n * 4) }
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const d = Math.hypot(x + 0.5 - n / 2, y + 0.5 - n / 2)
      if (d > 140) continue
      const c = d > 132 ? [20, 20, 20] : rgb
      img.data.set([c[0], c[1], c[2], 255], (y * n + x) * 4)
    }
  return img
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      queue: { type: 'string' },
      ...SEND_OPTIONS,
      out: { type: 'string', default: '.' }
    }
  })
  const material = PRESETS[0]
  const colors: [string, [number, number, number]][] = [
    ['red', [220, 40, 40]],
    ['blue', [40, 80, 220]],
    ['green', [30, 160, 60]]
  ]
  const stickers = new Map<string, BuiltSticker>()
  for (const [name, rgb] of colors) {
    const t = Date.now()
    const [s] = buildStickers(discArt(rgb), { ...DEFAULT_SETTINGS, heightMm: 25.4 })
    stickers.set(name, s)
    log.step(
      `built ${name}: ${s.widthMm.toFixed(2)} × ${s.heightMm.toFixed(2)} mm, ${s.cutPaths[0].length} cut points, ${Date.now() - t} ms`
    )
  }
  const layout = packLabels(
    [...stickers].map(([id, s]) => ({
      instanceId: id,
      stickerId: id,
      wMm: s.widthMm,
      hMm: s.heightMm
    })),
    DEFAULT_PAGE
  )
  const label = layout.labels[0]
  log.step(
    `layout: ${layout.labels.length} label, ${label.lengthMm.toFixed(2)} mm long, used ${layout.usedPct.toFixed(1)}%`
  )
  for (const p of label.placed)
    log.step(`  ${p.stickerId} at ${p.xMm.toFixed(2)}, ${p.yMm.toFixed(2)} mm`)

  let queue = values.queue ?? ''
  let jobs: string[] = []
  if (!shouldSend(values)) {
    const pdf = await buildLabelPdf(label, stickers)
    const cut = buildCutJob(
      labelCutPaths(label, stickers),
      { lengthMm: label.lengthMm, widthMm: PRINTABLE_WIDTH_MM },
      material.cut,
      material.calibration
    )
    writeFileSync(join(values.out!, 'sample-label.pdf'), pdf)
    writeFileSync(join(values.out!, 'sample-cut.prn'), cut)
    log.ok(
      `wrote sample-label.pdf (${pdf.length} bytes) and sample-cut.prn (${cut.length} bytes) to ${values.out} (not sent)`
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
    const out = await sendLabels(
      queue,
      [label],
      stickers,
      material,
      { mode: 'print+cut', copies: 1, colorMode: 'material' },
      {
        submitPdf: (q, pdf, title, opts) => submitPdf(q, pdf, title, opts),
        submitRaw: (q, bytes, title) => submitRaw(q, bytes, title),
        log: (m) => log.step(m)
      }
    )
    jobs = out.jobs
    log.ok(`sent ${jobs.length} jobs: ${jobs.join(', ')}`)
  }
  log.summary([
    `queue: ${queue || '(dry run)'}`,
    `material: ${material.id}, calibration X ${material.calibration.offsetXmm} mm, Y stretch ${material.calibration.scaleY} pivot ${material.calibration.anchorYmm} mm from end, Y offset ${material.calibration.offsetYmm} mm`,
    `label: ${label.lengthMm.toFixed(2)} mm, stickers: ${label.placed.map((p) => `${p.stickerId}@${p.xMm.toFixed(1)},${p.yMm.toFixed(1)}`).join(' ')}`,
    `jobs: ${jobs.join(', ') || 'none (dry run)'}`
  ])
}

main().catch((e: unknown) => {
  const msg = e instanceof Error ? e.message : String(e)
  log.error(msg)
  log.summary([`error: ${msg}`])
  process.exit(1)
})
