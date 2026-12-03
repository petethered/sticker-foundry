import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Material } from '../core/materials'
import { materialSchema } from '../core/project/schema'

/** The user's own materials (copies with their calibration), stored app-wide as materials.json in `dir` (userData). */
export class MaterialLibrary {
  private readonly file: string

  constructor(dir: string) {
    this.file = join(dir, 'materials.json')
  }

  /** Stored materials; entries that fail validation are skipped. */
  list(): Material[] {
    let raw: unknown
    try {
      raw = JSON.parse(readFileSync(this.file, 'utf8'))
    } catch {
      return []
    }
    if (!Array.isArray(raw)) return []
    return raw.flatMap((m) => {
      const r = materialSchema.safeParse(m)
      return r.success && !r.data.builtIn ? [r.data as Material] : []
    })
  }

  /** Adds or replaces a material by id. */
  save(m: Material): void {
    if (m.builtIn) throw new Error('Built-in materials cannot be changed; save a copy instead.')
    const valid = materialSchema.parse(m) as Material
    const rest = this.list().filter((x) => x.id !== m.id)
    writeFileSync(this.file, JSON.stringify([...rest, valid], null, 2))
  }
}
