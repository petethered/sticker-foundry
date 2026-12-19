import { mkdtempSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { encode } from 'fast-png'
import { expect, test } from '@playwright/test'
import { DEFAULT_PAGE } from '../src/core/layout/pack'
import { GRID_GUTTER_MM } from '../src/core/layout/sheet'
import { clickMenu, contactSheetPng, discPng, dropDisc, launch } from './helpers'

test('dropping a transparent PNG makes one sticker on one label', async () => {
  const { app, page } = await launch()
  await dropDisc(page)
  await expect(page.getByText(/Labels: 1,/)).toBeVisible({ timeout: 20_000 })
  await expect(page.locator('[data-sticker]')).toHaveCount(1)
  await expect(page.locator('[data-error]')).toHaveCount(0)
  await app.close()
})

// Edit → Undo is ⌘Z. Playwright's key presses reach only the page, never the native menu.
test('the rim slider changes the cut, and Undo puts it back', async () => {
  const { app, page } = await launch()
  await dropDisc(page)
  const row = page.locator('[data-sticker]')
  await expect(row).toHaveAttribute('data-cut-width-mm', /\d/, { timeout: 20_000 })
  const before = await row.getAttribute('data-cut-width-mm')
  await page.locator('input[data-setting=rimMm]').fill('4')
  // rim 1.5 → 4 mm on both sides: the cut grows by about 5 mm (the attribute is absent while rebuilding)
  await expect
    .poll(async () => Number(await row.getAttribute('data-cut-width-mm')) - Number(before), {
      timeout: 20_000
    })
    .toBeGreaterThan(4.5)
  // Focus stays on the slider: Undo there undoes the project, not the slider's own value.
  await clickMenu(app, ['Edit', 'Undo'])
  await expect(row).toHaveAttribute('data-cut-width-mm', before!, { timeout: 20_000 })
  await app.close()
})

test('save, start a new project, and open it again', async () => {
  const { app, page } = await launch()
  const file = join(mkdtempSync(join(tmpdir(), 'icstudio-')), 'test.icstudio')
  await app.evaluate(({ dialog }, path) => {
    dialog.showSaveDialog = (async () => ({
      canceled: false,
      filePath: path
    })) as typeof dialog.showSaveDialog
    dialog.showOpenDialog = (async () => ({
      canceled: false,
      filePaths: [path]
    })) as typeof dialog.showOpenDialog
  }, file)
  await dropDisc(page)
  await expect(page.locator('[data-sticker]')).toHaveCount(1)
  await clickMenu(app, ['File', 'Save'])
  await expect(page.getByText('test.icstudio')).toBeVisible()
  await clickMenu(app, ['File', 'New'])
  await expect(page.locator('[data-sticker]')).toHaveCount(0)
  await clickMenu(app, ['File', 'Open…'])
  await expect(page.locator('[data-sticker]')).toHaveCount(1)
  await expect(page.getByText(/Labels: 1,/)).toBeVisible({ timeout: 20_000 })
  await app.close()
})

test('a user material (with its calibration) stays available after New', async () => {
  const { app, page } = await launch()
  await page.locator('summary', { hasText: 'Material' }).click()
  await page.getByRole('button', { name: 'Duplicate' }).click()
  const select = page.locator('[data-setting=material]')
  await expect(select).toHaveValue(/gloss-paper-dye-/)
  await clickMenu(app, ['File', 'New'])
  await expect(select.locator('option', { hasText: 'Gloss paper (dye) copy' })).toHaveCount(1)
  await app.close()
})

test('Sheet mode has no Rotate (stickers are placed by the sheet builder)', async () => {
  const { app, page } = await launch()
  await dropDisc(page)
  await expect(page.getByText(/Labels: 1,/)).toBeVisible({ timeout: 20_000 })
  await page.getByRole('button', { name: 'Sticker sheets' }).click()
  const canvas = page.locator('canvas[data-label="0"]')
  await expect(canvas).toBeVisible({ timeout: 20_000 })
  const box = (await canvas.boundingBox())!
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await expect(page.getByRole('button', { name: 'Rotate' })).toHaveCount(0)
  await app.close()
})

test('cut alignment: enter scale readings for 2/4/6 in, see the correction, save it to a material copy', async () => {
  const { app, page } = await launch()
  await page.locator('summary', { hasText: 'Material' }).click()
  await page.getByRole('button', { name: 'Cut alignment…' }).click()
  await page.getByRole('button', { name: 'I already printed them' }).click()
  for (const L of [2, 4, 6])
    for (const c of [1, 2, 3]) await page.locator(`input[data-reading="${L}-${c}-top"]`).fill('0.5')
  await page.getByRole('button', { name: 'Work out the correction' }).click()
  await expect(page.getByRole('cell', { name: 'Along offset' })).toBeVisible()
  await page.getByRole('button', { name: /^Save to/ }).click()
  await expect(page.locator('[data-setting=material]')).toHaveValue(/gloss-paper-dye-/)
  await app.close()
})

test('Full Width sizes the sticker to about 90% of the label width', async () => {
  const { app, page } = await launch()
  await dropDisc(page)
  const row = page.locator('[data-sticker]')
  await expect(row).toHaveAttribute('data-cut-width-mm', /\d/, { timeout: 20_000 })
  await page.getByRole('button', { name: 'Full Width' }).click()
  // 90% of 107.95 mm is 97.2 mm for the whole sticker; the cut sits inside the 0.75 mm bleed
  await expect
    .poll(async () => Number(await row.getAttribute('data-cut-width-mm')), { timeout: 20_000 })
    .toBeGreaterThan(93)
  expect(Number(await row.getAttribute('data-cut-width-mm'))).toBeLessThan(97.3)
  await app.close()
})

test('a HEIC photo becomes an upright sticker', async () => {
  const { app, page } = await launch()
  const heic = readFileSync(join(__dirname, '../test/samples/rotated.heic'))
  await page.setInputFiles('input[type=file][data-add-images]', {
    name: 'IMG_0001.HEIC',
    mimeType: 'image/heic',
    buffer: heic
  })
  const row = page.locator('[data-sticker]')
  await expect(row).toHaveAttribute('data-cut-width-mm', /\d/, { timeout: 20_000 })
  await expect(page.locator('[data-error]')).toHaveCount(0)
  // the file is stored 200 × 100 with a turn-90° flag; upright it is twice as tall as wide
  const size = await row.getByText(/\d+(\.\d+)? × \d+(\.\d+)? mm/).textContent()
  const [w, h] = size!.match(/[\d.]+/g)!.map(Number)
  expect(h / w).toBeGreaterThan(1.5)
  await app.close()
})

test('New on an unsaved project asks first: Cancel keeps it, Don’t save discards it', async () => {
  const { app, page } = await launch()
  await clickMenu(app, ['File', 'New'])
  await expect(page.getByRole('dialog')).toHaveCount(0) // nothing to lose yet
  await dropDisc(page)
  await expect(page.locator('[data-sticker]')).toHaveCount(1)
  await clickMenu(app, ['File', 'New'])
  const dialog = page.getByRole('dialog', { name: /Save changes/ })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('[data-sticker]')).toHaveCount(1)
  await clickMenu(app, ['File', 'New'])
  await dialog.getByRole('button', { name: 'Don’t save' }).click()
  await expect(page.locator('[data-sticker]')).toHaveCount(0)
  await app.close()
})

test('Save in the unsaved-changes dialog saves, then carries on', async () => {
  const { app, page } = await launch()
  const file = join(mkdtempSync(join(tmpdir(), 'icstudio-')), 'kept.icstudio')
  await app.evaluate(({ dialog }, path) => {
    dialog.showSaveDialog = (async () => ({
      canceled: false,
      filePath: path
    })) as typeof dialog.showSaveDialog
  }, file)
  await dropDisc(page)
  await clickMenu(app, ['File', 'New'])
  await page
    .getByRole('dialog', { name: /Save changes/ })
    .getByRole('button', { name: 'Save', exact: true })
    .click()
  await expect(page.locator('[data-sticker]')).toHaveCount(0)
  expect(readFileSync(file).length).toBeGreaterThan(0)
  await app.close()
})

test('closing the window with unsaved changes asks first', async () => {
  const { app, page } = await launch()
  await dropDisc(page)
  await expect(page.locator('[data-sticker]')).toHaveCount(1)
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
  const dialog = page.getByRole('dialog', { name: /Save changes/ })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1)
  await app.close()
})

test('quitting with unsaved changes asks first, and Don’t save quits', async () => {
  const { app, page } = await launch()
  await dropDisc(page)
  await expect(page.locator('[data-sticker]')).toHaveCount(1)
  const exited = new Promise<void>((resolve) => app.process().once('exit', () => resolve()))
  await app.evaluate(({ app: electronApp }) => electronApp.quit())
  const dialog = page.getByRole('dialog', { name: /Save changes/ })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Don’t save' }).click()
  await exited
})

test('clicking a sticker on the label selects it in the list too', async () => {
  const { app, page } = await launch()
  const input = page.locator('input[type=file][data-add-images]')
  await input.setInputFiles({ name: 'first.png', mimeType: 'image/png', buffer: discPng() })
  await input.setInputFiles({ name: 'second.png', mimeType: 'image/png', buffer: discPng() })
  const rows = page.locator('[data-sticker]')
  await expect(rows.nth(1)).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByText(/Labels: 1,/)).toBeVisible({ timeout: 20_000 })
  // the first sticker is packed first, into the label's top-left corner
  const label = page.locator('canvas[data-label="0"]')
  const box = (await label.boundingBox())!
  const pxPerMm = box.width / 107.95
  await label.click({ position: { x: 20 * pxPerMm, y: 20 * pxPerMm } })
  await expect(rows.nth(0)).toHaveAttribute('aria-selected', 'true')
  await expect(rows.nth(1)).toHaveAttribute('aria-selected', 'false')
  await app.close()
})

test('Backspace on a sticker picked on the label asks, then removes it', async () => {
  const { app, page } = await launch()
  await dropDisc(page)
  await expect(page.getByText(/Labels: 1,/)).toBeVisible({ timeout: 20_000 })
  // a lone sticker sits centred across the label, against its top edge
  const label = page.locator('canvas[data-label="0"]')
  const box = (await label.boundingBox())!
  await label.click({ position: { x: box.width / 2, y: (25 * box.width) / 107.95 } })
  await page.keyboard.press('Backspace')
  const dialog = page.getByRole('dialog', { name: /Remove/ })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.locator('[data-sticker]')).toHaveCount(1)
  await page.keyboard.press('Backspace')
  await dialog.getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(page.locator('[data-sticker]')).toHaveCount(0)
  await app.close()
})

test('a sheet background prints behind the stickers and shows in the preview', async () => {
  const { app, page } = await launch()
  await dropDisc(page)
  await expect(page.getByText(/Labels: 1,/)).toBeVisible({ timeout: 20_000 })
  const data = new Uint8ClampedArray(8 * 8 * 4)
  for (let i = 0; i < data.length; i += 4) data.set([0, 180, 90, 255], i)
  await page.locator('input[type=file][data-background-image]').setInputFiles({
    name: 'green.png',
    mimeType: 'image/png',
    buffer: Buffer.from(encode({ width: 8, height: 8, data, channels: 4, depth: 8 }))
  })
  await expect(page.getByText(/green\.png, scaled to cover/)).toBeVisible()
  // a point in the label's corner, away from the sticker, turns the background's green
  // (give or take the knife's edge band shading drawn over it)
  const near = (px: number[] | null): boolean =>
    !!px && Math.abs(px[0] - 0) < 15 && Math.abs(px[1] - 180) < 15 && Math.abs(px[2] - 90) < 15
  await expect
    .poll(
      () =>
        page
          .evaluate(() => {
            // the label goes away briefly while the stickers rebuild with the wider bleed
            const c = document.querySelector<HTMLCanvasElement>('canvas[data-label="0"]')
            if (!c) return null
            return [
              ...c
                .getContext('2d')!
                .getImageData(c.width - 4, c.height - 4, 1, 1)
                .data.slice(0, 3)
            ]
          })
          .then(near),
      { timeout: 20_000 }
    )
    .toBe(true)
  await page.getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(page.getByText(/green\.png/)).toHaveCount(0)
  await app.close()
})

test('pasting a copied image makes a sticker named "Pasted image"', async () => {
  const { app, page } = await launch()
  await page.evaluate((b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
    const data = new DataTransfer()
    data.items.add(new File([bytes], 'image.png', { type: 'image/png' }))
    window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data }))
  }, discPng().toString('base64'))
  await expect(page.locator('[data-sticker]')).toHaveCount(1)
  await expect(page.locator('[data-sticker]')).toContainText('Pasted image')
  await expect(page.getByText(/Labels: 1,/)).toBeVisible({ timeout: 20_000 })
  await app.close()
})

test('an image dragged from a browser is downloaded and becomes a sticker', async () => {
  const png = discPng()
  const server = createServer((req, res) => {
    if (req.url === '/art/disc.png') res.writeHead(200, { 'content-type': 'image/png' }).end(png)
    else res.writeHead(200, { 'content-type': 'text/html' }).end('<p>a page</p>')
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const { app, page } = await launch()
  const drop = (html: string, uriList: string): Promise<void> =>
    page.evaluate(
      ([html, uriList]) => {
        const data = new DataTransfer()
        data.setData('text/html', html)
        data.setData('text/uri-list', uriList)
        window.dispatchEvent(new DragEvent('drop', { dataTransfer: data, cancelable: true }))
      },
      [html, uriList]
    )
  // A linked image: the <img> is the picture, the URI list is the link's page.
  await drop(`<a href="${base}/page"><img src="${base}/art/disc.png"></a>`, `${base}/page`)
  await expect(page.locator('[data-sticker]')).toHaveCount(1)
  await expect(page.locator('[data-sticker]')).toContainText('disc.png')
  // An image inlined as a data: URL (common in search results).
  await drop(`<img src="data:image/png;base64,${png.toString('base64')}">`, '')
  await expect(page.locator('[data-sticker]')).toHaveCount(2)
  await expect(page.locator('[data-sticker]').nth(1)).toContainText('Web image.png')
  // A link to a web page is refused with a reason, and adds nothing.
  await drop('', `${base}/page`)
  await expect(page.getByRole('alert')).toContainText('Could not add that image')
  await expect(page.locator('[data-sticker]')).toHaveCount(2)
  await app.close()
  server.close()
})

test('with no printer set up, stickers can still be made and saved', async () => {
  // Pointing CUPS at a socket that isn't there: lpstat fails, as on a Mac with no iColor queue.
  const { app, page } = await launch({ CUPS_SERVER: '/nonexistent/cups.sock' })
  const file = join(mkdtempSync(join(tmpdir(), 'icstudio-')), 'no-printer.icstudio')
  await app.evaluate(({ dialog }, path) => {
    dialog.showSaveDialog = (async () => ({
      canceled: false,
      filePath: path
    })) as typeof dialog.showSaveDialog
  }, file)
  await expect(
    page.getByText('No iColor 250 on this Mac. You can still make and save stickers.')
  ).toBeVisible()
  await dropDisc(page)
  await expect(page.getByText(/Labels: 1,/)).toBeVisible({ timeout: 20_000 })
  await expect(page.locator('button.send')).toBeDisabled()
  await clickMenu(app, ['File', 'Save'])
  await expect(page.getByText('no-printer.icstudio')).toBeVisible()
  expect(readFileSync(file).length).toBeGreaterThan(0)
  await app.close()
})

test('Duplicate copies the sticker, Remove asks, and the arrows move the selection', async () => {
  const { app, page } = await launch()
  await dropDisc(page)
  const rows = page.locator('[data-sticker]')
  await expect(rows).toHaveCount(1)
  await clickMenu(app, ['Stickers', 'Duplicate'])
  await expect(rows).toHaveCount(2)
  await expect(rows.nth(1)).toHaveAttribute('aria-selected', 'true')
  await expect(rows.nth(1)).toContainText('disc copy.png')
  await page.locator('h1').click()
  await page.keyboard.press('ArrowUp')
  await expect(rows.nth(0)).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('=')
  await expect(rows.nth(0).locator('input[type=number]')).toHaveValue('2')
  await clickMenu(app, ['Stickers', 'Remove…'])
  const dialog = page.getByRole('dialog', { name: /Remove “disc.png”/ })
  await dialog.getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(rows).toHaveCount(1)
  await clickMenu(app, ['Edit', 'Undo'])
  await expect(rows).toHaveCount(2)
  await clickMenu(app, ['Stickers', 'Sticker Sheets'])
  await expect(page.getByRole('button', { name: 'Sticker sheets' })).toHaveAttribute(
    'aria-pressed',
    'true'
  )
  await app.close()
})

test('Open Recent brings a saved project back after New', async () => {
  const { app, page } = await launch()
  const file = join(mkdtempSync(join(tmpdir(), 'icstudio-')), 'recent.icstudio')
  await app.evaluate(({ dialog }, path) => {
    dialog.showSaveDialog = (async () => ({
      canceled: false,
      filePath: path
    })) as typeof dialog.showSaveDialog
  }, file)
  await dropDisc(page)
  await expect(page.locator('[data-sticker]')).toHaveCount(1)
  await clickMenu(app, ['File', 'Save'])
  await expect(page.getByText('recent.icstudio')).toBeVisible()
  await clickMenu(app, ['File', 'New'])
  await expect(page.locator('[data-sticker]')).toHaveCount(0)
  await clickMenu(app, ['File', 'Open Recent', 'recent.icstudio'])
  await expect(page.locator('[data-sticker]')).toHaveCount(1)
  await app.close()
})

test('Add contact sheet makes one sticker per cell, without the grid lines', async () => {
  const { app, page } = await launch()
  await page.setInputFiles('input[type=file][data-add-contact-sheet]', {
    name: 'sheet.png',
    mimeType: 'image/png',
    buffer: contactSheetPng()
  })
  await expect(page.locator('[data-sticker]')).toHaveCount(6, { timeout: 20_000 })
  await expect(page.locator('[data-sticker]').first()).toContainText('sheet 1.png')
  await expect(page.locator('[data-error]')).toHaveCount(0)
  // each cell's disc is 120 px of a 400 px sheet; cut alone it is about as wide as tall
  const row = page.locator('[data-sticker]').first()
  await expect(row).toHaveAttribute('data-cut-width-mm', /\d/, { timeout: 20_000 })
  const size = await row.getByText(/\d+(\.\d+)? × \d+(\.\d+)? mm/).textContent()
  const [w, h] = size!.match(/[\d.]+/g)!.map(Number)
  expect(w / h).toBeGreaterThan(0.9)
  expect(w / h).toBeLessThan(1.1)
  await app.close()
})

test('a sticker too big for the label is set to the largest size that fits, with a notice', async () => {
  const { app, page } = await launch()
  await dropDisc(page)
  await expect(page.getByText(/Labels: 1,/)).toBeVisible({ timeout: 20_000 })
  await page.locator('[data-setting=heightMm]').fill('400')
  await expect(page.getByRole('alert')).toContainText('largest size that fits', {
    timeout: 20_000
  })
  await expect(page.getByRole('list', { name: 'Stickers that don’t fit' })).toHaveCount(0)
  const height = Number(await page.locator('[data-setting=heightMm]').inputValue())
  expect(height).toBeLessThan(400)
  expect(height).toBeGreaterThan(80)
  // one Undo goes back to before the oversized edit, not to the size that can't print
  // (out of the field: inside it, Undo undoes the typing)
  await page.locator('[data-setting=heightMm]').blur()
  await clickMenu(app, ['Edit', 'Undo'])
  await expect(page.locator('[data-setting=heightMm]')).toHaveValue('50')
  await app.close()
})

test('turning a sticker 90° swaps its width and height', async () => {
  const { app, page } = await launch()
  await page.setInputFiles('input[type=file][data-add-images]', {
    name: 'wide.png',
    mimeType: 'image/png',
    buffer: contactSheetPng()
  })
  const row = page.locator('[data-sticker]')
  const size = async (): Promise<number[]> =>
    (await row.getByText(/\d+(\.\d+)? × \d+(\.\d+)? mm/).textContent())!
      .match(/[\d.]+/g)!
      .map(Number)
  await expect(row).toHaveAttribute('data-cut-width-mm', /\d/, { timeout: 20_000 })
  const [w, h] = await size()
  await page.getByRole('button', { name: 'Turn right 90°' }).click()
  await expect.poll(async () => (await size())[0], { timeout: 20_000 }).toBeCloseTo(h, 0)
  expect((await size())[1]).toBeCloseTo(w, 0)
  await app.close()
})

test('Sticker sheets 2 across puts four stickers on a 4 in sheet, each filling its cell', async () => {
  const { app, page } = await launch()
  await page.setInputFiles('input[type=file][data-add-contact-sheet]', {
    name: 'sheet.png',
    mimeType: 'image/png',
    buffer: contactSheetPng()
  })
  await expect(page.locator('[data-sticker]')).toHaveCount(6, { timeout: 20_000 })
  await page.getByRole('button', { name: 'Sticker sheets' }).click()
  await page.locator('.chip', { hasText: /^4 in$/ }).click()
  const twoAcross = page.getByRole('button', { name: '2 across' })
  await twoAcross.click()
  await expect(twoAcross).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: 'Auto layout' })).toHaveAttribute(
    'aria-pressed',
    'false'
  )
  await expect(page.getByText(/4 per sheet, .* 2 sheets/)).toBeVisible({ timeout: 20_000 })
  // two across the usable width with one gutter between: each disc is cut nearly a cell wide
  const cellMm = (DEFAULT_PAGE.printableWidthMm - 2 * DEFAULT_PAGE.edgeMm - GRID_GUTTER_MM) / 2
  const row = page.locator('[data-sticker]').first()
  await expect
    .poll(async () => Number(await row.getAttribute('data-cut-width-mm')), { timeout: 20_000 })
    .toBeGreaterThan(cellMm * 0.9)
  expect(Number(await row.getAttribute('data-cut-width-mm'))).toBeLessThan(cellMm)
  await page.getByRole('button', { name: '3 across' }).click()
  await expect(page.getByText(/9 per sheet, .* 1 sheet$/)).toBeVisible({ timeout: 20_000 })
  await app.close()
})
