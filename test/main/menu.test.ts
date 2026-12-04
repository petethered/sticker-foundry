import type { MenuItemConstructorOptions } from 'electron'
import { expect, test, vi } from 'vitest'
import type { MenuCommand } from '../../src/shared/api'
import { fileMenuItems, menuTemplate, type MenuActions } from '../../src/main/menu'

const actions = () => {
  const sent: MenuCommand[] = []
  const a: MenuActions = {
    send: (c) => void sent.push(c),
    showFileMenu: vi.fn(),
    clearRecent: vi.fn(),
    checkForUpdates: vi.fn()
  }
  return { a, sent }
}

const items = (m: MenuItemConstructorOptions[]): MenuItemConstructorOptions[] =>
  m.flatMap((i) => [i, ...(Array.isArray(i.submenu) ? items(i.submenu) : [])])
const byLabel = (m: MenuItemConstructorOptions[], label: string): MenuItemConstructorOptions =>
  items(m).find((i) => i.label === label)!
const click = (i: MenuItemConstructorOptions): void => (i.click as () => void)()

test('every shortcut is used once', () => {
  const keys = items(menuTemplate([], actions().a, true))
    .map((i) => i.accelerator)
    .filter(Boolean)
  expect(new Set(keys).size).toBe(keys.length)
})

test('File menu items send their commands', () => {
  const { a, sent } = actions()
  const m = menuTemplate([], a, true)
  for (const [label, key] of [
    ['New', 'CmdOrCtrl+N'],
    ['Open…', 'CmdOrCtrl+O'],
    ['Save', 'CmdOrCtrl+S'],
    ['Save As…', 'Shift+CmdOrCtrl+S'],
    ['Add Images…', 'CmdOrCtrl+I'],
    ['Add Contact Sheet…', 'Shift+CmdOrCtrl+I'],
    ['Print…', 'CmdOrCtrl+P']
  ]) {
    expect(byLabel(m, label).accelerator).toBe(key)
    click(byLabel(m, label))
  }
  expect(sent.map((c) => c.type)).toEqual([
    'new',
    'open',
    'save',
    'saveAs',
    'addImages',
    'addContactSheet',
    'print'
  ])
})

test('Open Recent lists projects by file name and can be cleared', () => {
  const { a, sent } = actions()
  const recent = fileMenuItems(['/x/One.icstudio', '/y/Two.icstudio'], a).find(
    (i) => i.label === 'Open Recent'
  )!.submenu as MenuItemConstructorOptions[]
  expect(recent.map((i) => i.label)).toEqual([
    'One.icstudio',
    'Two.icstudio',
    undefined,
    'Clear Menu'
  ])
  click(recent[1])
  expect(sent).toEqual([{ type: 'openRecent', path: '/y/Two.icstudio' }])
  click(recent[3])
  expect(a.clearRecent).toHaveBeenCalled()
})

test('an empty Open Recent says so and cannot be cleared', () => {
  const recent = fileMenuItems([], actions().a).find((i) => i.label === 'Open Recent')!
    .submenu as MenuItemConstructorOptions[]
  expect(recent.map((i) => [i.label, i.enabled])).toEqual([
    ['No Recent Projects', false],
    ['Clear Menu', false]
  ])
})

test('⌘F pops up the File menu from a hidden item', () => {
  const { a } = actions()
  const show = byLabel(menuTemplate([], a, true), 'Show File Menu')
  expect(show).toMatchObject({ accelerator: 'CmdOrCtrl+F', visible: false })
  click(show)
  expect(a.showFileMenu).toHaveBeenCalled()
})

test('Remove has no accelerator, so Backspace keeps deleting text in fields', () => {
  expect(byLabel(menuTemplate([], actions().a, true), 'Remove…').accelerator).toBeUndefined()
})

test('the app menu has Check for Updates… after About', () => {
  const { a } = actions()
  const appMenu = menuTemplate([], a, true)[0].submenu as MenuItemConstructorOptions[]
  expect(appMenu.slice(0, 2).map((i) => i.role ?? i.label)).toEqual(['about', 'Check for Updates…'])
  click(appMenu[1])
  expect(a.checkForUpdates).toHaveBeenCalled()
})
