/** Extensions of the image files the app makes stickers from (the Add Images picker's filter). */
export const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'heic', 'heif']
/** Image files the app makes stickers from. HEIC/HEIF are converted to PNG on the way in. */
export const IMAGE_FILE = new RegExp(`\\.(${IMAGE_EXTENSIONS.join('|')})$`, 'i')
/** Apple's photo format, which Chromium cannot decode. */
export const HEIC_FILE = /\.(heic|heif)$/i
/** The file input's accept list, matching IMAGE_FILE. */
export const IMAGE_ACCEPT =
  'image/png,image/jpeg,image/webp,image/gif,image/bmp,image/heic,image/heif,.heic,.heif'

/** Extension an image is stored under in the project file; converted HEICs are PNGs. */
export function storedExt(name: string): string {
  if (HEIC_FILE.test(name)) return '.png'
  return (IMAGE_FILE.exec(name)?.[0] ?? '.png').toLowerCase()
}
