/** Undo/redo over immutable snapshots. `limit` caps the number of states kept. */
export class History<T> {
  private states: T[]
  private index = 0

  constructor(
    initial: T,
    private readonly limit = 100
  ) {
    this.states = [initial]
  }

  get current(): T {
    return this.states[this.index]
  }

  get canUndo(): boolean {
    return this.index > 0
  }

  get canRedo(): boolean {
    return this.index < this.states.length - 1
  }

  push(next: T): void {
    this.states = this.states.slice(0, this.index + 1)
    this.states.push(next)
    if (this.states.length > this.limit)
      this.states = this.states.slice(this.states.length - this.limit)
    this.index = this.states.length - 1
  }

  /** Replaces the current state in place (e.g. while a slider is still moving). */
  replace(next: T): void {
    this.states[this.index] = next
  }

  undo(): T {
    if (this.canUndo) this.index--
    return this.current
  }

  redo(): T {
    if (this.canRedo) this.index++
    return this.current
  }
}
