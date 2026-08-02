import { describe, expect, test } from 'bun:test'
import { DEFAULT_SETTINGS } from '@quickdraw/shared'
import { containsCanonicalWord, createInitialState, enterPhase, isExactCanonicalGuess, normalizeText, projectPublicSnapshot } from './index'

describe('domain foundation', () => {
  test('creates isolated initial state', () => {
    const first = createInitialState()
    const second = createInitialState()
    first.settings.rounds = 5
    expect(second.settings).toEqual(DEFAULT_SETTINGS)
    expect(first.phase).toBe('LOBBY')
  })

  test('enters a guarded timed phase', () => {
    const state = createInitialState()
    const effects = enterPhase(state, 'DRAW', 1_000, 5_000)
    expect(state.phaseRevision).toBe(1)
    expect(state.phaseEndsAt).toBe(6_000)
    expect(effects.some((effect) => effect.type === 'scheduleDeadline')).toBe(true)
  })

  test('normalizes canonical text safely', () => {
    expect(normalizeText('  Café---Racer ')).toBe('cafe racer')
    expect(isExactCanonicalGuess('Café racer!', 'cafe racer')).toBe(true)
    expect(containsCanonicalWord('a cafe racer today', 'café racer')).toBe(true)
    expect(containsCanonicalWord('catapult', 'cat')).toBe(false)
  })

  test('public projection has no secret fields', () => {
    const state = createInitialState()
    const json = JSON.stringify(projectPublicSnapshot(state, 0))
    expect(json).not.toContain('wordOptions')
    expect(json).not.toContain('token')
  })
})
