import { net } from 'electron'
import type { DroppedFile } from '../shared/api'
import { IMAGE_FILE } from '../shared/images'
import { extForType, nameForImage } from '../shared/webImage'

/** Larger than any sticker art should be; stops a stray drag of a huge file filling memory. */
const MAX_BYTES = 64 * 1024 * 1024

type Fetch = (url: string) => Promise<Response>

/**
 * Downloads an image dragged (or pasted) in from a browser. Runs in the main process so the
 * page's CORS rules and the renderer's CSP don't apply. Throws with a message fit for the user.
 */
export async function fetchImage(
  url: string,
  // Chromium's net.fetch refuses data: URLs; Node's fetch decodes them.
  fetchFn: Fetch = (u) => (/^data:/i.test(u) ? fetch(u) : net.fetch(u))
): Promise<DroppedFile> {
  if (!/^(https?:|data:image\/)/i.test(url))
    throw new Error('only web images can be added this way')
  const res = await fetchFn(url)
  if (!res.ok)
    throw new Error(`the site answered ${res.status}${res.statusText ? ` ${res.statusText}` : ''}`)
  const type = res.headers.get('content-type')
  const name = nameForImage(url, type)
  // Some servers send images untyped or as octet-stream; trust an image file name in the URL then.
  const untyped = /^((application|binary)\/octet-stream)?$/i.test((type ?? '').split(';')[0].trim())
  const urlNamesImage = !/^data:/i.test(url) && IMAGE_FILE.test(new URL(url).pathname)
  if (!extForType(type) && !(untyped && urlNamesImage)) {
    throw new Error(
      `it is not a PNG, JPEG, WebP, GIF, BMP or HEIC image${type ? ` (${type.split(';')[0]})` : ''}`
    )
  }
  const length = Number(res.headers.get('content-length'))
  if (length > MAX_BYTES) throw new Error('the image is too large')
  const bytes = new Uint8Array(await res.arrayBuffer())
  if (bytes.length > MAX_BYTES) throw new Error('the image is too large')
  if (bytes.length === 0) throw new Error('the image is empty')
  return { name, bytes }
}
