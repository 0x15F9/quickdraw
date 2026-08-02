import { describe, expect, test } from 'bun:test'
import { projectPartialReveal, projectPublicSnapshot } from './projection'
import { DomainDriver } from './test-driver'

describe('secret isolation', () => {
  test('public state never serializes choices, tokens, or the active word', () => {
    const driver = new DomainDriver().startTwoPlayers().choose()
    const publicJson = JSON.stringify(projectPublicSnapshot(driver.state, driver.now))
    expect(publicJson).not.toContain('cat')
    expect(publicJson).not.toContain('rocket')
    expect(publicJson).not.toContain('piano')
    expect(publicJson).not.toContain('token-')
    expect(publicJson).not.toContain('wordOptions')
  })

  test('redacts word-containing wrong guesses and hides correct answer text', () => {
    const driver = new DomainDriver().startTwoPlayers().choose()
    driver.state.turn!.guesses = {
      '1': { slot: 1, text: 'a cat drawing', rating: 'hot', correct: false, automatic: false },
      '2': { slot: 2, text: 'cat', rating: null, correct: true, automatic: true }
    }
    const reveal = projectPartialReveal(driver.state)
    expect(reveal[0]).toEqual({ kind: 'rated', slot: 1, text: '[redacted]', rating: 'hot', redacted: true })
    expect(reveal[1]).toEqual({ kind: 'correct', slot: 2 })
    expect(JSON.stringify(reveal)).not.toContain('a cat drawing')
  })

  test('broadcast effects before reveal do not contain the canonical word', () => {
    const driver = new DomainDriver().startTwoPlayers().choose()
    driver.phaseDeadline()
    driver.command('b', { type: 'submitGuess', turnId: driver.state.turn!.id, cycle: 1, text: 'dog' })
    const broadcasts = driver.lastEffects.filter((effect) => effect.type === 'broadcast')
    expect(JSON.stringify(broadcasts)).not.toContain('cat')
  })
})
