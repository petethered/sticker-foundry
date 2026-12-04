/**
 * icolor-cut: send rectangles as a raw cut job to the iColor 250.
 *   npm run icolor-cut -- --rect x,y,w,h [--rect ...] [--length mm] [--queue name] [--no-calibration] [--send]
 * Rectangles are in mm from the page's top-left (X across the roll, Y along the feed).
 */
import { SEND_OPTIONS, shouldSend } from './sendGate'
import { writeFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import {
  DEFAULT_CALIBRATION,
  effectiveOffsetY,
  IDENTITY_CALIBRATION,
  toCommanded
} from '../core/printer/calibration'
import { buildCutJob, DEFAULT_CUT } from '../core/printer/cutjob'
import { MIN_LENGTH_MM, PRINTABLE_WIDTH_MM as PAGE_WIDTH_MM } from '../core/printer/device'
import type { Path } from '../core/types'
import { mmToCut } from '../core/units'
import { findQueues, submitRaw } from '../main/cups'
import { log } from './log'

const rectPathMm = (x: number, y: number, w: number, h: number): Path => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + h },
  { x, y: y + h }
]

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      rect: { type: 'string', multiple: true },
      length: { type: 'string' },
      queue: { type: 'string' },
      'no-calibration': { type: 'boolean', default: false },
      ...SEND_OPTIONS
    }
  })
  const rects = (values.rect ?? []).map((r) => {
    const n = r.split(',').map(Number)
    if (n.length !== 4 || n.some((v) => !Number.isFinite(v)))
      throw new Error(`--rect needs x,y,w,h in mm, got "${r}"`)
    return { x: n[0], y: n[1], w: n[2], h: n[3] }
  })
  if (rects.length === 0) throw new Error('give at least one --rect x,y,w,h (mm)')

  const bottom = Math.max(...rects.map((r) => r.y + r.h))
  const lengthMm = values.length ? Number(values.length) : Math.max(MIN_LENGTH_MM, bottom + 5)
  const cal = values['no-calibration'] ? IDENTITY_CALIBRATION : DEFAULT_CALIBRATION
  log.step(`page ${PAGE_WIDTH_MM} mm wide × ${lengthMm.toFixed(2)} mm long`)
  log.step(
    values['no-calibration']
      ? 'calibration off'
      : `calibration X offset ${cal.offsetXmm} mm, Y stretch ${cal.scaleY} pivoting ${cal.anchorYmm} mm before the end (Y offset here ${effectiveOffsetY(cal, lengthMm).toFixed(2)} mm)`
  )

  const paths = rects.map((r, i) => {
    const target = rectPathMm(r.x, r.y, r.w, r.h)
    const cmd = target.map((p) => toCommanded(p, cal, lengthMm))
    log.step(
      `rect ${i + 1}: ${r.x},${r.y} ${r.w}×${r.h} mm → units ${Math.round(mmToCut(cmd[0].x))},${Math.round(mmToCut(cmd[0].y))} .. ${Math.round(mmToCut(cmd[2].x))},${Math.round(mmToCut(cmd[2].y))}`
    )
    return target
  })
  const job = buildCutJob(paths, { lengthMm, widthMm: PAGE_WIDTH_MM }, DEFAULT_CUT, cal)
  const hpgl = Buffer.from(job.slice(16)).toString('latin1')
  const header = Buffer.from(job.slice(0, 16)).toString('hex')
  log.step(`header ${header}`)
  log.step(`hpgl ${hpgl}`)

  let queueName = values.queue ?? ''
  let jobId = 'dry run'
  if (!shouldSend(values)) {
    const file = 'icolor-cut.prn'
    writeFileSync(file, job)
    log.ok(`wrote ${file}: ${job.length} bytes (not sent)`)
  } else {
    if (!queueName) {
      const queues = (await findQueues()).filter((q) => q.enabled)
      log.step(
        `found ${queues.length} enabled iColor queue(s): ${queues.map((q) => q.name).join(', ') || 'none'}`
      )
      if (queues.length !== 1)
        throw new Error(
          'pick a queue with --queue (need exactly one enabled iColor queue to auto-select)'
        )
      queueName = queues[0].name
    }
    log.step(`sending ${job.length} bytes to ${queueName}`)
    jobId = await submitRaw(queueName, job, 'icolor-cut')
    log.ok(`sent: job ${jobId}`)
  }
  log.summary([
    `queue: ${queueName || '(none)'}`,
    `page: ${PAGE_WIDTH_MM} x ${lengthMm.toFixed(2)} mm, calibration: ${values['no-calibration'] ? 'off' : 'default'}`,
    `shapes: ${rects.length}`,
    `job: ${jobId}`,
    `header: ${header}`,
    `hpgl: ${hpgl}`
  ])
}

main().catch((e: unknown) => {
  log.error(e instanceof Error ? e.message : String(e))
  log.summary([`error: ${e instanceof Error ? e.message : String(e)}`])
  process.exit(1)
})
