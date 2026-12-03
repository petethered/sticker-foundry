import { IMAGE_FILE } from '../shared/images'

const PROJECT = /\.icstudio$/i

/** Splits paths opened from Finder (dock drop, Open With, double-click) by what the app does with them. */
export function sortOpenedPaths(paths: string[]): {
  projects: string[]
  images: string[]
  ignored: string[]
} {
  const projects = paths.filter((p) => PROJECT.test(p))
  const images = paths.filter((p) => IMAGE_FILE.test(p))
  const ignored = paths.filter((p) => !PROJECT.test(p) && !IMAGE_FILE.test(p))
  return { projects, images, ignored }
}
