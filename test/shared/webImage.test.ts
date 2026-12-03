import { expect, test } from 'vitest'
import { extForType, imageSources, nameForImage, pastedName } from '../../src/shared/webImage'

test('an <img> in dragged HTML comes before the URI list (which may be a link around it)', () => {
  const html =
    '<a href="https://x.com/page"><img alt="cat" src="https://cdn.x.com/cat.png?w=1&amp;h=2"></a>'
  expect(imageSources({ html, uriList: 'https://x.com/page' })).toEqual([
    'https://cdn.x.com/cat.png?w=1&h=2',
    'https://x.com/page'
  ])
})

test('URI list comments, blank lines and non-web URLs are dropped; duplicates collapse', () => {
  const uriList =
    '# comment\r\nhttps://a.com/1.jpg\r\n\r\nfile:///Users/me/x.png\r\nhttps://a.com/1.jpg'
  expect(imageSources({ uriList })).toEqual(['https://a.com/1.jpg'])
})

test('a pasted URL counts; pasted prose does not; data:image URLs are kept', () => {
  expect(imageSources({ text: ' https://a.com/b.webp ' })).toEqual(['https://a.com/b.webp'])
  expect(imageSources({ text: 'look at https://a.com/b.webp' })).toEqual([])
  expect(imageSources({ html: "<img src='data:image/png;base64,AAAA'>" })).toEqual([
    'data:image/png;base64,AAAA'
  ])
  expect(imageSources({ text: 'data:text/html,hi' })).toEqual([])
})

test('MIME types map to stored extensions', () => {
  expect(extForType('image/jpeg; charset=binary')).toBe('.jpg')
  expect(extForType('IMAGE/PNG')).toBe('.png')
  expect(extForType('image/svg+xml')).toBeNull()
  expect(extForType(null)).toBeNull()
})

test('names come from the URL file name, else the type', () => {
  expect(nameForImage('https://a.com/img/My%20Cat.PNG?x=1', 'image/png')).toBe('My Cat.PNG')
  expect(nameForImage('https://a.com/photos/12345', 'image/jpeg')).toBe('12345.jpg')
  expect(nameForImage('https://a.com/render.php', 'image/webp')).toBe('render.webp')
  expect(nameForImage('https://a.com/', 'image/gif')).toBe('Web image.gif')
  expect(nameForImage('data:image/png;base64,AAAA', 'image/png')).toBe('Web image.png')
})

test('clipboard images get a "Pasted image" name; real file names are kept', () => {
  expect(pastedName('image.png', 'image/png')).toBe('Pasted image.png')
  expect(pastedName('', 'image/jpeg')).toBe('Pasted image.jpg')
  expect(pastedName('holiday.jpg', 'image/jpeg')).toBe('holiday.jpg')
})
