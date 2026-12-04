import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { encode } from 'fast-png'
import { _electron as electron, type ElectronApplication, type Page } from '@playwright/test'

/** A 200 × 200 transparent PNG with an opaque disc. */
export function discPng(): Buffer {
  const n = 200,
    data = new Uint8Array(n * n * 4)
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++)
      if (Math.hypot(x + 0.5 - n / 2, y + 0.5 - n / 2) <= 80)
        data.set([210, 40, 90, 255], (y * n + x) * 4)
  return Buffer.from(encode({ width: n, height: n, data, channels: 4, depth: 8 }))
}

/** Launches the built app with a fresh, empty user-data folder; `env` is added to this process's environment. */
export async function launch(
  env: Record<string, string> = {}
): Promise<{ app: ElectronApplication; page: Page }> {
  const userData = mkdtempSync(join(tmpdir(), 'icolor-userdata-'))
  const app = await electron.launch({
    args: ['out/main/index.js', `--user-data-dir=${userData}`],
    env: { ...(process.env as Record<string, string>), ...env }
  })
  const page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  // Tests end with unsaved work; destroy the windows so quitting skips the unsaved-changes question.
  const close = app.close.bind(app)
  app.close = async () => {
    await app
      .evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((w) => w.destroy()))
      .catch(() => {})
    await close()
  }
  return { app, page }
}

export async function dropDisc(page: Page): Promise<void> {
  await page.setInputFiles('input[type=file][data-add-images]', {
    name: 'disc.png',
    mimeType: 'image/png',
    buffer: discPng()
  })
}

/** Clicks a menu-bar item by its label path, e.g. ['Stickers', 'Duplicate'], as the user would. */
export async function clickMenu(app: ElectronApplication, path: string[]): Promise<void> {
  await app.evaluate(({ Menu, BrowserWindow }, path) => {
    let items = Menu.getApplicationMenu()!.items
    let item: Electron.MenuItem | undefined
    for (const label of path) {
      item = items.find((i) => i.label === label)
      if (!item) throw new Error(`No menu item ${path.join(' → ')}`)
      items = item.submenu?.items ?? []
    }
    item!.click(undefined, BrowserWindow.getAllWindows()[0])
  }, path)
}

/** A white 3 × 2 contact sheet: six discs in cells drawn with black grid lines. */
export function contactSheetPng(): Buffer {
  const w = 600,
    h = 400,
    data = new Uint8Array(w * h * 4).fill(255)
  const line = (x: number, y: number): boolean =>
    [0, 198, 398, 596].some((v) => x >= v && x < v + 4) ||
    [0, 198, 396].some((v) => y >= v && y < v + 4)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const cx = 100 + 200 * Math.floor(x / 200),
        cy = 100 + 198 * Math.floor(y / 200)
      if (line(x, y)) data.set([10, 10, 10, 255], (y * w + x) * 4)
      else if (Math.hypot(x + 0.5 - cx, y + 0.5 - cy) <= 60)
        data.set([40, 90 + (x >> 4), 200, 255], (y * w + x) * 4)
    }
  return Buffer.from(encode({ width: w, height: h, data, channels: 4, depth: 8 }))
}
