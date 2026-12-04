import { useEffect } from 'react'
import type { MenuCommand } from '../../shared/api'
import { useStore } from './store'

const modalOpen = (): boolean => document.querySelector('.modal-backdrop') !== null

/** Inputs whose own ⌘Z undoes typing. Sliders and checkboxes aren't: ⌘Z there undoes the project. */
const TYPING_INPUTS = ['text', 'number', 'search', 'email', 'url', 'password']

function isTypingField(t: Element | null): boolean {
  return (
    (t instanceof HTMLElement && t.isContentEditable) ||
    t instanceof HTMLTextAreaElement ||
    (t instanceof HTMLInputElement && TYPING_INPUTS.includes(t.type))
  )
}

/** True for a form control, which keeps its own keys (Backspace, arrows, +/−, Esc). */
function isEditable(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false
  return (
    t.isContentEditable ||
    t instanceof HTMLInputElement ||
    t instanceof HTMLTextAreaElement ||
    t instanceof HTMLSelectElement
  )
}

/** The sticker a key or menu item acts on: the list row with focus, else the selected one. */
function targetStickerId(): string | null {
  const row = document.activeElement?.closest<HTMLElement>('[data-sticker]')
  return row?.dataset.sticker ?? useStore.getState().selected
}

/** Carries out a menu item, chosen by click or by its shortcut (built in src/main/menu.ts). */
function runMenuCommand(command: MenuCommand): void {
  const s = useStore.getState()
  // Undo and Redo act on the text being typed, if any, even inside a dialog.
  if (command.type === 'undo' || command.type === 'redo') {
    if (isTypingField(document.activeElement)) document.execCommand(command.type)
    else if (!modalOpen()) s[command.type]()
    return
  }
  if (modalOpen()) return
  switch (command.type) {
    case 'new':
      return s.unlessUnsaved(s.newProject)
    case 'open':
      return s.openProject()
    case 'openRecent':
      return s.openRecent(command.path)
    case 'save':
      return void s.save()
    case 'saveAs':
      return void s.save(true)
    case 'addImages':
      return void window.icolor
        .pickImages()
        .then(s.addFiles)
        .catch((e: unknown) =>
          s.setNotice(`Could not add those images: ${e instanceof Error ? e.message : String(e)}`)
        )
    case 'addContactSheet':
      return void window.icolor
        .pickImages()
        .then(s.addContactSheets)
        .catch((e: unknown) =>
          s.setNotice(
            `Could not add that contact sheet: ${e instanceof Error ? e.message : String(e)}`
          )
        )
    case 'print':
      // Only moves focus to the send button: sending stays a deliberate press.
      return document.querySelector<HTMLButtonElement>('[data-send]')?.focus()
    case 'duplicate': {
      const id = targetStickerId()
      return id ? s.duplicateSticker(id) : undefined
    }
    case 'remove': {
      const id = targetStickerId()
      return id ? s.askRemove(id) : undefined
    }
    case 'layoutFree':
      return s.update({ layoutMode: 'free' })
    case 'layoutSheet':
      return s.update({ layoutMode: 'sheet' })
  }
}

/** Moves the selection one sticker up or down the list, carrying keyboard focus if a row has it. */
function moveSelection(by: 1 | -1): void {
  const { project, select } = useStore.getState()
  const ids = project.stickers.map((s) => s.id)
  if (ids.length === 0) return
  const at = ids.indexOf(targetStickerId() ?? '')
  const next = ids[at < 0 ? 0 : Math.min(ids.length - 1, Math.max(0, at + by))]
  select(next)
  const rowFocused = document.activeElement?.closest('[data-sticker]')
  if (rowFocused) document.querySelector<HTMLElement>(`[data-sticker="${next}"]`)?.focus()
}

/** Keys without a menu item: they act on the sticker list, so text fields keep them. */
function onKey(e: KeyboardEvent): void {
  if (e.altKey || e.ctrlKey || e.repeat || modalOpen() || isEditable(e.target)) return
  const s = useStore.getState()
  const plain = !e.metaKey
  switch (e.key) {
    // ⌘ is allowed, as in Finder.
    case 'Backspace':
    case 'Delete': {
      const id = targetStickerId()
      if (!id) return
      s.askRemove(id)
      break
    }
    case 'ArrowUp':
    case 'ArrowDown':
      if (!plain) return
      moveSelection(e.key === 'ArrowUp' ? -1 : 1)
      break
    case '+':
    case '=':
    case '-': {
      // Quantity only means something in Free layout.
      const sticker = s.project.stickers.find((x) => x.id === targetStickerId())
      if (!plain || !sticker || s.project.layoutMode !== 'free') return
      s.setQty(sticker.id, sticker.qty + (e.key === '-' ? -1 : 1))
      break
    }
    case 'Escape':
      if (!plain || (!s.selected && !s.selectedInstance)) return
      s.select(null)
      s.selectInstance(null)
      break
    default:
      return
  }
  e.preventDefault()
}

/** Listens for menu commands and the sticker-list keys for as long as the app is mounted. */
export function useShortcuts(): void {
  useEffect(() => {
    const stop = window.icolor.onMenuCommand(runMenuCommand)
    window.addEventListener('keydown', onKey)
    return () => {
      stop()
      window.removeEventListener('keydown', onKey)
    }
  }, [])
}
