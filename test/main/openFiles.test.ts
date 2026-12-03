import { expect, test } from 'vitest'
import { sortOpenedPaths } from '../../src/main/openFiles'

test('Finder opens: projects open as projects, images become stickers, anything else is ignored', () => {
  expect(
    sortOpenedPaths([
      '/a/Stickers.icstudio',
      '/a/cat.PNG',
      '/a/b.jpeg',
      '/a/notes.txt',
      '/a/x.webp',
      '/a/IMG_1.HEIC',
      '/a/p.heif'
    ])
  ).toEqual({
    projects: ['/a/Stickers.icstudio'],
    images: ['/a/cat.PNG', '/a/b.jpeg', '/a/x.webp', '/a/IMG_1.HEIC', '/a/p.heif'],
    ignored: ['/a/notes.txt']
  })
})
