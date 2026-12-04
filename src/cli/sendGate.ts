import { log } from './log'

/** The flags every hardware CLI takes: nothing goes to the printer without --send. */
export const SEND_OPTIONS = {
  send: { type: 'boolean', default: false },
  /** Kept so older commands still work; files are written unless --send is given anyway. */
  'dry-run': { type: 'boolean', default: false }
} as const

/**
 * True when the job should go to the printer: --send given, and --dry-run not. Otherwise says
 * the files are only written, and how to send them.
 */
export function shouldSend(values: { send?: boolean; 'dry-run'?: boolean }): boolean {
  if (values.send && !values['dry-run']) {
    log.warn('sending to the printer: stock must be loaded and someone at the printer')
    return true
  }
  log.warn(
    'not sending: writing the job files only. Add --send to send it, with stock loaded and someone at the printer.'
  )
  return false
}
