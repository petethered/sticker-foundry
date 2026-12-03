import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { migrate, ProjectError, type Project } from './schema'

const PROJECT_JSON = 'project.json'

/** A .icstudio file: a zip with project.json and the original images under images/. */
export function saveProject(p: Project, images: Map<string, Uint8Array>): Uint8Array {
  const files: Record<string, Uint8Array> = { [PROJECT_JSON]: strToU8(JSON.stringify(p, null, 2)) }
  for (const [path, bytes] of images) files[path] = bytes
  return zipSync(files)
}

export function loadProject(zip: Uint8Array): {
  project: Project
  images: Map<string, Uint8Array>
} {
  let files: Record<string, Uint8Array>
  try {
    files = unzipSync(zip)
  } catch {
    throw new ProjectError(
      'corrupt',
      'The project file is damaged or is not an Sticker Foundry project.'
    )
  }
  const json = files[PROJECT_JSON]
  if (!json) throw new ProjectError('corrupt', 'The project file has no project.json.')
  let raw: unknown
  try {
    raw = JSON.parse(strFromU8(json))
  } catch {
    throw new ProjectError('corrupt', 'The project.json inside the project file is damaged.')
  }
  const project = migrate(raw)
  const images = new Map<string, Uint8Array>()
  for (const s of project.stickers) {
    const bytes = files[s.image]
    if (!bytes)
      throw new ProjectError(
        'missing-image',
        `The project file is missing the image ${s.image} for "${s.name}".`
      )
    images.set(s.image, bytes)
  }
  // a missing background just doesn't print; the stickers are what matter
  if (project.background && files[project.background.image])
    images.set(project.background.image, files[project.background.image])
  return { project, images }
}
