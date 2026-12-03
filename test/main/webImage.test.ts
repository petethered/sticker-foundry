import { expect, test, vi } from 'vitest'

vi.mock('electron', () => ({ net: { fetch: vi.fn() } }))
const { fetchImage } = await import('../../src/main/webImage')

const reply =
  (body: BodyInit | null, init: ResponseInit = {}) =>
  async (): Promise<Response> =>
    new Response(body, init)

test('a web image downloads with a name from its URL', async () => {
  const f = await fetchImage(
    'https://a.com/x/cat.png',
    reply(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'image/png' } })
  )
  expect(f.name).toBe('cat.png')
  expect([...f.bytes]).toEqual([1, 2, 3])
})

test('octet-stream is accepted when the URL names an image file', async () => {
  const f = await fetchImage(
    'https://a.com/cat.jpg',
    reply(new Uint8Array([9]), { headers: { 'content-type': 'application/octet-stream' } })
  )
  expect(f.name).toBe('cat.jpg')
})

test('data:image URLs decode', async () => {
  const f = await fetchImage('data:image/png;base64,AQID', (u) => fetch(u))
  expect(f.name).toBe('Web image.png')
  expect([...f.bytes]).toEqual([1, 2, 3])
})

test('web pages, unsupported images, errors and non-web URLs are refused with a reason', async () => {
  await expect(
    fetchImage('https://a.com/page', reply('<html>', { headers: { 'content-type': 'text/html' } }))
  ).rejects.toThrow(/not a PNG/)
  await expect(
    fetchImage(
      'https://a.com/logo.svg',
      reply('<svg/>', { headers: { 'content-type': 'image/svg+xml' } })
    )
  ).rejects.toThrow(/image\/svg\+xml/)
  await expect(
    fetchImage('https://a.com/cat.png', reply(null, { status: 404, statusText: 'Not Found' }))
  ).rejects.toThrow('the site answered 404 Not Found')
  await expect(fetchImage('file:///etc/passwd', reply(''))).rejects.toThrow(/only web images/)
})
