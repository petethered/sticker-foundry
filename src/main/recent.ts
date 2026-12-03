import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const MAX_RECENT = 10

/** Recently opened or saved projects, newest first, stored as recent.json in `dir` (userData). */
export class RecentProjects {
  private readonly file: string
  private readonly listeners: (() => void)[] = []

  constructor(
    dir: string,
    private readonly exists: (path: string) => boolean = existsSync
  ) {
    this.file = join(dir, 'recent.json')
  }

  private read(): string[] {
    try {
      const raw: unknown = JSON.parse(readFileSync(this.file, 'utf8'))
      return Array.isArray(raw) ? raw.filter((p): p is string => typeof p === 'string') : []
    } catch {
      return []
    }
  }

  /** Paths that still exist, newest first. */
  list(): string[] {
    return this.read().filter((p) => this.exists(p))
  }

  add(path: string): void {
    this.write([path, ...this.read().filter((p) => p !== path)].slice(0, MAX_RECENT))
  }

  clear(): void {
    this.write([])
  }

  /** Calls `cb` after every change (the File menu's Open Recent list follows it). */
  onChange(cb: () => void): void {
    this.listeners.push(cb)
  }

  private write(paths: string[]): void {
    writeFileSync(this.file, JSON.stringify(paths, null, 2))
    for (const cb of this.listeners) cb()
  }
}
