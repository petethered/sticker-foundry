import { expect, test } from 'vitest'
import { History } from '../../src/core/history'

test('undo and redo walk the stack; a new push clears redo', () => {
  const h = new History('a')
  h.push('b')
  h.push('c')
  expect(h.undo()).toBe('b')
  expect(h.undo()).toBe('a')
  expect(h.canUndo).toBe(false)
  expect(h.redo()).toBe('b')
  h.push('d')
  expect(h.canRedo).toBe(false)
  expect(h.current).toBe('d')
  expect(h.undo()).toBe('b')
})

test('the stack is capped at its limit', () => {
  const h = new History(0, 3)
  for (let i = 1; i <= 5; i++) h.push(i)
  h.undo()
  h.undo()
  expect(h.canUndo).toBe(false)
  expect(h.current).toBe(3)
})

test('replace swaps the current state without adding an undo step', () => {
  const h = new History('a')
  h.push('b')
  h.replace('b2')
  expect(h.current).toBe('b2')
  expect(h.undo()).toBe('a')
})
