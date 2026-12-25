// Shows states one at a time, however fast they arrive. Each step keeps the
// previous state up for `before`, then shows the next and rests for `after`.
export type Step = { before: number; after: number }

export type ShowQueueHooks<T> = {
  begin: (prev: T, next: T, backlog: number) => Step
  show: (next: T) => void
  // This step may start during the previous one's rest.
  canInterrupt: (prev: T, next: T) => boolean
}

// Past this the viewer is too far behind to be worth replaying.
export const MAX_BACKLOG = 5

export class ShowQueue<T> {
  private shown: T | null = null
  private waiting: T[] = []
  private phase: 'idle' | 'before' | 'after' = 'idle'
  private current: T | null = null
  private timer: ReturnType<typeof setTimeout> | undefined
  private idleCallbacks = new Set<() => void>()

  constructor(private hooks: ShowQueueHooks<T>) {}

  get latest(): T | null {
    return this.waiting.at(-1) ?? (this.phase === 'before' ? this.current : this.shown)
  }

  push(next: T): void {
    if (this.shown === null || this.waiting.length >= MAX_BACKLOG) {
      this.jump(next)
      return
    }
    this.waiting.push(next)
    if (this.phase === 'after' && this.waiting.length === 1 && this.hooks.canInterrupt(this.shown, next)) {
      clearTimeout(this.timer)
      this.phase = 'idle'
    }
    if (this.phase === 'idle') this.advance()
  }

  // Straight to a state, dropping everything in between. `rest` is how long
  // to wait before the next one, for a state that takes a moment to appear.
  jump(next: T | null, rest = 0): void {
    clearTimeout(this.timer)
    this.waiting = []
    this.phase = 'idle'
    this.shown = next
    if (next !== null) this.hooks.show(next)
    if (rest > 0) {
      this.phase = 'after'
      this.timer = setTimeout(() => this.advance(), rest)
    } else {
      this.settle()
    }
  }

  // Runs `callback` once nothing is playing or waiting. Returns a cancel.
  whenIdle(callback: () => void): () => void {
    if (this.phase === 'idle') {
      callback()
      return () => {}
    }
    this.idleCallbacks.add(callback)
    return () => this.idleCallbacks.delete(callback)
  }

  dispose(): void {
    clearTimeout(this.timer)
    this.waiting = []
    this.phase = 'idle'
    this.shown = null
    this.idleCallbacks.clear()
  }

  private advance(): void {
    const next = this.waiting.shift()
    if (next === undefined || this.shown === null) {
      this.phase = 'idle'
      this.settle()
      return
    }
    this.phase = 'before'
    this.current = next
    const step = this.hooks.begin(this.shown, next, this.waiting.length)
    const land = () => {
      this.shown = next
      this.phase = 'after'
      this.hooks.show(next)
      this.timer = setTimeout(() => this.advance(), step.after)
    }
    if (step.before <= 0) land()
    else this.timer = setTimeout(land, step.before)
  }

  private settle(): void {
    const callbacks = [...this.idleCallbacks]
    this.idleCallbacks.clear()
    for (const callback of callbacks) callback()
  }
}
