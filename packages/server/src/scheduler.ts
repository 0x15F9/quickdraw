import type { DomainDeadline } from './domain'

export interface SchedulerClock {
  now(): number
  set(callback: () => void, milliseconds: number): ReturnType<typeof setTimeout>
  clear(timer: ReturnType<typeof setTimeout>): void
}

const systemClock: SchedulerClock = {
  now: Date.now,
  set: (callback, milliseconds) => setTimeout(callback, milliseconds),
  clear: clearTimeout
}

export class DeadlineScheduler {
  readonly #deadlines = new Map<string, DomainDeadline>()
  readonly #onDeadline: (deadline: DomainDeadline) => void
  readonly #clock: SchedulerClock
  #timer: ReturnType<typeof setTimeout> | null = null

  constructor(onDeadline: (deadline: DomainDeadline) => void, clock: SchedulerClock = systemClock) {
    this.#onDeadline = onDeadline
    this.#clock = clock
  }

  schedule(deadline: DomainDeadline) {
    this.#deadlines.set(deadline.key, deadline)
    this.#arm()
  }

  cancel(key: string) {
    this.#deadlines.delete(key)
    this.#arm()
  }

  clear() {
    this.#deadlines.clear()
    if (this.#timer) this.#clock.clear(this.#timer)
    this.#timer = null
  }

  pending() {
    return [...this.#deadlines.values()].sort((a, b) => a.at - b.at)
  }

  #arm() {
    if (this.#timer) this.#clock.clear(this.#timer)
    this.#timer = null
    const next = this.pending()[0]
    if (!next) return
    this.#timer = this.#clock.set(() => {
      this.#timer = null
      const current = this.#deadlines.get(next.key)
      if (!current || current.at !== next.at) {
        this.#arm()
        return
      }
      this.#deadlines.delete(next.key)
      this.#onDeadline(current)
      this.#arm()
    }, Math.max(0, next.at - this.#clock.now()))
  }
}
