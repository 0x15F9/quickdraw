import { describe, expect, test } from 'bun:test'
import { DeadlineScheduler, type SchedulerClock } from './scheduler'

describe('deadline scheduler', () => {
  test('arms only the nearest deadline and preserves later deadlines', () => {
    let now = 100
    let callback: (() => void) | null = null
    const clock: SchedulerClock = {
      now: () => now,
      set: (next) => { callback = next; return 1 as unknown as ReturnType<typeof setTimeout> },
      clear: () => { callback = null }
    }
    const fired: string[] = []
    const scheduler = new DeadlineScheduler((deadline) => fired.push(deadline.key), clock)
    scheduler.schedule({ key: 'later', kind: 'phase', at: 300, turnId: 1, phaseRevision: 1 })
    scheduler.schedule({ key: 'first', kind: 'slotGrace', at: 200, turnId: 1, phaseRevision: 1, slot: 0 })
    expect(scheduler.pending().map((item) => item.key)).toEqual(['first', 'later'])
    now = 200
    const fire = callback as (() => void) | null
    fire?.()
    expect(fired).toEqual(['first'])
    expect(scheduler.pending().map((item) => item.key)).toEqual(['later'])
  })
})
