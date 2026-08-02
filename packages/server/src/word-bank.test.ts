import { describe, expect, test } from 'bun:test'
import { normalizeText } from './domain'
import { sampleWordOptions, WORD_BANK } from './word-bank'

describe('server-only word bank', () => {
  test('samples three distinct unused options', () => {
    const used = WORD_BANK.slice(0, 5).map(normalizeText)
    const options = sampleWordOptions(used, () => 0)
    expect(new Set(options).size).toBe(3)
    expect(options.every((word) => !used.includes(normalizeText(word)))).toBe(true)
  })

  test('falls back after pool exhaustion', () => {
    const options = sampleWordOptions(WORD_BANK.map(normalizeText), () => 0)
    expect(new Set(options).size).toBe(3)
  })
})
