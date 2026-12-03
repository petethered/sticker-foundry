import pc from 'picocolors'

/** Colored CLI output: cyan progress, green success, yellow warning, red error. */
export const log = {
  step: (msg: string): void => console.log(pc.cyan(`• ${msg}`)),
  ok: (msg: string): void => console.log(pc.green(`✓ ${msg}`)),
  warn: (msg: string): void => console.log(pc.yellow(`! ${msg}`)),
  error: (msg: string): void => console.error(pc.red(`✗ ${msg}`)),
  /** Plain-text block for pasting back to Claude: no colors, after a fixed separator. */
  summary: (lines: string[]): void => {
    console.log('')
    console.log('===== SUMMARY (paste back to Claude) =====')
    for (const l of lines) console.log(l)
    console.log('==========================================')
  }
}
