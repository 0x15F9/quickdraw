export class FakeClock {
  #now: number

  constructor(now = 1_700_000_000_000) {
    this.#now = now
  }

  now = () => this.#now

  advance(milliseconds: number) {
    this.#now += milliseconds
    return this.#now
  }
}

export const sequence = <T>(values: readonly T[]) => {
  let index = 0
  return () => {
    const value = values[index]
    if (value === undefined) throw new Error('Test sequence exhausted')
    index += 1
    return value
  }
}
