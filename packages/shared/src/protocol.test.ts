import { describe, expect, test } from 'bun:test'
import { ClientCommandSchema, DEFAULT_SETTINGS, isClientCommand, isGameSettings, isServerMessage } from './protocol'

describe('client command schema', () => {
  test('accepts every command discriminant', () => {
    const commands = [
      { type: 'join', name: 'A' },
      { type: 'setName', name: 'B' },
      { type: 'claimSlot', slot: 1 },
      { type: 'setSettings', settings: DEFAULT_SETTINGS },
      { type: 'start' },
      { type: 'chooseWord', turnId: 1, optionIndex: 0 },
      { type: 'beginStroke', turnId: 1, phaseRevision: 1, strokeId: 's', style: { color: '#ffffff', width: 0.01 }, point: { x: 0, y: 1 } },
      { type: 'appendStroke', turnId: 1, phaseRevision: 1, strokeId: 's', points: [{ x: 0.5, y: 0.5 }] },
      { type: 'endStroke', turnId: 1, phaseRevision: 1, strokeId: 's', points: [] },
      { type: 'submitGuess', turnId: 1, cycle: 1, text: 'cat' },
      { type: 'rateGuess', turnId: 1, cycle: 1, slot: 1, rating: 'hot' },
      { type: 'confirmCorrect', turnId: 1, cycle: 1, slot: 1 },
      { type: 'submitHint', turnId: 1, cycle: 1, text: 'animal' },
      { type: 'leave' },
      { type: 'forceStop' },
      { type: 'playAgain' },
      { type: 'nextRound' },
      { type: 'resync' }
    ]

    expect(commands.every(isClientCommand)).toBe(true)
  })

  test('rejects malformed and oversized commands', () => {
    expect(isClientCommand({ type: 'join', name: '' })).toBe(false)
    expect(isClientCommand({ type: 'submitGuess', turnId: 1, cycle: 1, text: 'x'.repeat(81) })).toBe(false)
    expect(isClientCommand({ type: 'appendStroke', turnId: 1, phaseRevision: 1, strokeId: 's', points: Array.from({ length: 65 }, () => ({ x: 0, y: 0 })) })).toBe(false)
    expect(isClientCommand({ type: 'unknown' })).toBe(false)
  })

  test('forbids unknown properties', () => {
    expect(isClientCommand({ type: 'start', secret: 'leak' })).toBe(false)
    expect(ClientCommandSchema).toBeDefined()
  })
})

describe('shared value guards', () => {
  test('checks bounded settings', () => {
    expect(isGameSettings(DEFAULT_SETTINGS)).toBe(true)
    expect(isGameSettings({ ...DEFAULT_SETTINGS, rounds: 0 })).toBe(false)
  })

  test('checks server messages', () => {
    expect(isServerMessage({ type: 'error', code: 'bad_command', message: 'Nope' })).toBe(true)
    expect(isServerMessage({ type: 'wordOptions', turnId: 1, options: ['a', 'b'] })).toBe(false)
  })
})
