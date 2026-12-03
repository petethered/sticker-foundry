import { execFile } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { COLOR_MATCHING, MAX_LENGTH_MM, MIN_LENGTH_MM, PAGE_WIDTH_PT } from '../core/printer/device'
import { mmToPt } from '../core/units'
import type { QueueInfo, QueueStatus } from '../shared/api'

/** Absolute paths: a shell alias or PATH entry can shadow `lp`, and Electron's PATH is minimal anyway. */
export const LP = '/usr/bin/lp'
export const LPSTAT = '/usr/bin/lpstat'

export type Runner = (
  cmd: string,
  args: string[]
) => Promise<{ stdout: string; stderr: string; code: number }>

export const execRunner: Runner = (cmd, args) =>
  new Promise((resolve) => {
    execFile(cmd, args, { encoding: 'utf8' }, (err, stdout, stderr) => {
      const code = err ? (typeof err.code === 'number' ? err.code : 1) : 0
      resolve({ stdout, stderr: stderr || (err && code !== 0 ? err.message : ''), code })
    })
  })

export class QueueError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'QueueError'
  }
}

export type Queue = QueueInfo
export type { QueueStatus }

const ICOLOR_URI = /usb:\/\/(UniNet|Primera)\/(iColor250|LX610)/i

/** The print queues that point at an iColor 250 / LX610. */
export async function findQueues(run: Runner = execRunner): Promise<Queue[]> {
  const devices = await run(LPSTAT, ['-v'])
  const printers = await run(LPSTAT, ['-p'])
  const enabled = new Map<string, boolean>()
  for (const line of printers.stdout.split('\n')) {
    const m = /^printer (\S+) (.*)$/.exec(line)
    if (m) enabled.set(m[1], !/^disabled/.test(m[2]))
  }
  const queues: Queue[] = []
  for (const line of devices.stdout.split('\n')) {
    const m = /^device for (\S+): (\S+)/.exec(line)
    if (m && ICOLOR_URI.test(m[2]))
      queues.push({ name: m[1], uri: m[2], enabled: enabled.get(m[1]) ?? false })
  }
  return queues
}

/** The queue's state and its latest message, from `lpstat -l -p`. */
export async function queueState(name: string, run: Runner = execRunner): Promise<QueueStatus> {
  const r = await run(LPSTAT, ['-l', '-p', name])
  if (r.code !== 0) return { state: 'unknown', message: (r.stderr || r.stdout).trim() }
  const lines = r.stdout.split('\n')
  const head = lines[0] ?? ''
  const detail = (lines[1] ?? '').trim()
  const message = /^[A-Z][\w ]*:/.test(detail) ? '' : detail
  if (/ disabled since/.test(head)) return { state: 'disabled', message }
  if (/ now printing /.test(head)) return { state: 'printing', message }
  if (/ is idle\./.test(head)) return { state: 'idle', message }
  return { state: 'unknown', message: head.trim() }
}

async function submit(
  args: string[],
  bytes: Uint8Array,
  ext: string,
  run: Runner
): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'icolor-'))
  const file = join(dir, `job.${ext}`)
  try {
    await writeFile(file, bytes)
    const r = await run(LP, [...args, file])
    const id = /request id is (\S+)/.exec(r.stdout)
    if (r.code !== 0 || !id)
      throw new QueueError((r.stderr || r.stdout).trim() || `lp exited with code ${r.code}`)
    return id[1]
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

/** Sends bytes straight to the printer, skipping every CUPS filter. Returns the job id. */
export function submitRaw(
  name: string,
  bytes: Uint8Array,
  title: string,
  run: Runner = execRunner
): Promise<string> {
  return submit(['-d', name, '-o', 'raw', '-t', title], bytes, 'prn', run)
}

export interface PdfOptions {
  lengthMm: number
  colorMatching: string
  quality: 1 | 2 | 3 | 4
  saturation: number
}

/** Prints a PDF through the installed driver (interim print path). Page is 306 pt wide. */
export async function submitPdf(
  name: string,
  pdf: Uint8Array,
  title: string,
  opts: PdfOptions,
  run: Runner = execRunner
): Promise<string> {
  // lp splits -o values on spaces, so only known driver values may reach it.
  if (!(COLOR_MATCHING as readonly string[]).includes(opts.colorMatching))
    throw new QueueError(`Unknown color setting "${opts.colorMatching}"`)
  if (!Number.isInteger(opts.saturation) || opts.saturation < 60 || opts.saturation > 100)
    throw new QueueError(`Saturation ${opts.saturation} is outside 60-100`)
  if (![1, 2, 3, 4].includes(opts.quality))
    throw new QueueError(`Print quality ${opts.quality} is not 1-4`)
  if (!(opts.lengthMm >= MIN_LENGTH_MM && opts.lengthMm <= MAX_LENGTH_MM))
    throw new QueueError(
      `Label length ${opts.lengthMm} mm is outside ${MIN_LENGTH_MM}-${MAX_LENGTH_MM} mm`
    )
  const args = [
    '-d',
    name,
    '-t',
    title,
    '-o',
    `media=Custom.${PAGE_WIDTH_PT.toFixed(2)}x${mmToPt(opts.lengthMm).toFixed(2)}`,
    '-o',
    `ColorMatching=${opts.colorMatching}`,
    '-o',
    `PrintQuality=Quality${opts.quality}`,
    '-o',
    `Saturation=${opts.saturation}`
  ]
  return submit(args, pdf, 'pdf', run)
}
