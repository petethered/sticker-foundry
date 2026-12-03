import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { RecentProjects } from '../../src/main/recent'

const setup = () => {
  const dir = mkdtempSync(join(tmpdir(), 'recent-'))
  const file = (name: string): string => {
    const p = join(dir, name)
    writeFileSync(p, 'x')
    return p
  }
  return { dir, file }
}

test('adding the same path twice keeps one entry, at the front', () => {
  const { dir, file } = setup()
  const r = new RecentProjects(dir)
  const a = file('a.icstudio'),
    b = file('b.icstudio')
  r.add(a)
  r.add(b)
  r.add(a)
  expect(r.list()).toEqual([a, b])
  expect(new RecentProjects(dir).list()).toEqual([a, b])
})

test('an eleventh entry evicts the oldest', () => {
  const { dir, file } = setup()
  const r = new RecentProjects(dir)
  const paths = Array.from({ length: 11 }, (_, i) => file(`p${i}.icstudio`))
  for (const p of paths) r.add(p)
  expect(r.list()).toHaveLength(10)
  expect(r.list()[0]).toBe(paths[10])
  expect(r.list()).not.toContain(paths[0])
})

test('paths that no longer exist are dropped on read', () => {
  const { dir, file } = setup()
  const r = new RecentProjects(dir)
  r.add(file('keep.icstudio'))
  r.add(join(dir, 'gone.icstudio'))
  expect(r.list()).toEqual([join(dir, 'keep.icstudio')])
})

test('a damaged recent.json reads as empty', () => {
  const { dir } = setup()
  writeFileSync(join(dir, 'recent.json'), '{nope')
  expect(new RecentProjects(dir).list()).toEqual([])
})

test('clear empties the list, and listeners hear every change', () => {
  const { dir, file } = setup()
  const r = new RecentProjects(dir)
  let changes = 0
  r.onChange(() => changes++)
  r.add(file('a.icstudio'))
  r.clear()
  expect(r.list()).toEqual([])
  expect(new RecentProjects(dir).list()).toEqual([])
  expect(changes).toBe(2)
})
