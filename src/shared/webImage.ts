import { IMAGE_FILE } from './images'

/** Image types a sticker can be made from, by MIME type, with the extension each is stored under. */
const IMAGE_EXT: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/bmp': '.bmp',
  'image/heic': '.heic',
  'image/heif': '.heif'
}

const WEB_URL = /^(https?:|data:image\/)/i

/**
 * Where a drag from a browser (or a paste) says its image lives, best guess first. An <img> in
 * the HTML is the picture itself; the URI list can be a link wrapped around it, so it comes after.
 * Only http(s) and data:image URLs are returned.
 */
export function imageSources(data: { html?: string; uriList?: string; text?: string }): string[] {
  const found: string[] = []
  const img = /<img\b[^>]*?\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(data.html ?? '')
  if (img) found.push(decodeEntities(img[1] ?? img[2] ?? img[3] ?? ''))
  for (const line of (data.uriList ?? '').split(/\r?\n/)) {
    if (line.trim() && !line.startsWith('#')) found.push(line.trim())
  }
  const text = data.text?.trim() ?? ''
  if (text && !/\s/.test(text)) found.push(text)
  return [...new Set(found.filter((u) => WEB_URL.test(u)))]
}

function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
}

/** Extension for a MIME type we can make stickers from, or null. */
export function extForType(contentType: string | null | undefined): string | null {
  const type = (contentType ?? '').split(';')[0].trim().toLowerCase()
  return IMAGE_EXT[type] ?? null
}

/**
 * A sticker name for an image fetched from `url`: the URL's file name when it has an image
 * extension, otherwise its last path segment (or "Web image") with the type's extension.
 */
export function nameForImage(url: string, contentType: string | null | undefined): string {
  const ext = extForType(contentType) ?? '.png'
  if (/^data:/i.test(url)) return `Web image${ext}`
  let segment: string
  try {
    segment = decodeURIComponent(new URL(url).pathname.split('/').filter(Boolean).pop() ?? '')
  } catch {
    segment = ''
  }
  if (IMAGE_FILE.test(segment)) return segment
  const stem = segment.replace(/\.[^.]*$/, '').trim()
  return `${stem || 'Web image'}${ext}`
}

/** Clipboard images arrive as "image.png"; give them a name that says where they came from. */
export function pastedName(name: string, type: string): string {
  if (name && !/^image\.\w+$/i.test(name)) return name
  return `Pasted image${extForType(type) ?? IMAGE_FILE.exec(name)?.[0] ?? '.png'}`
}
