import { describe, expect, test } from 'bun:test'
import { FIXED_DURATIONS, LIMITS } from '@quickdraw/shared'
import { projectPublicSnapshot } from './projection'
import { DomainDriver } from './test-driver'

describe('turn reducer', () => {
  test('gives the drawer two seconds to pick a challenge by default', () => {
    const driver = new DomainDriver().startTwoPlayers()
    expect(driver.state.phase).toBe('CHOOSE')
    expect(driver.state.phaseEndsAt! - driver.now).toBe(2_000)
  })

  test('runs choose, draw, exact guess, reveal, and rotation', () => {
    const driver = new DomainDriver().startTwoPlayers().choose(0)
    expect(driver.state.phase).toBe('DRAW')
    driver.phaseDeadline()
    expect(driver.state.phase).toBe('GUESS')
    driver.command('b', { type: 'submitGuess', turnId: driver.state.turn!.id, cycle: 1, text: 'CAT!' })
    expect(driver.state.phase).toBe('TURN_REVEAL')
    expect(driver.state.scores['1']).toBe(1)
    expect(driver.state.scores['0']).toBe(1)
    driver.phaseDeadline()
    expect(driver.state.phase).toBe('CHOOSE')
    expect(driver.state.turnsThisRound).toBe(1)
    expect(driver.state.turn?.drawing).toEqual([])
  })

  test('runs wrong rating, partial reveal, hint, and another cycle', () => {
    const driver = new DomainDriver().startTwoPlayers().choose()
    driver.phaseDeadline()
    driver.command('b', { type: 'submitGuess', turnId: driver.state.turn!.id, cycle: 1, text: 'dog' })
    expect(driver.state.phase).toBe('RATE')
    driver.command('a', { type: 'rateGuess', turnId: driver.state.turn!.id, cycle: 1, slot: 1, rating: 'hot' })
    expect(driver.state.phase).toBe('PARTIAL_REVEAL')
    expect(driver.state.turn?.partialReveal[0]).toMatchObject({ kind: 'rated', text: 'dog', rating: 'hot' })
    driver.phaseDeadline()
    expect(driver.state.phase).toBe('HINT')
    driver.phaseDeadline()
    expect(driver.state.phase).toBe('GUESS')
    expect(driver.state.turn?.guessCycle).toBe(2)
  })

  test('defaults unresolved ratings to cold at timeout', () => {
    const driver = new DomainDriver().startTwoPlayers().choose()
    driver.phaseDeadline()
    driver.command('b', { type: 'submitGuess', turnId: driver.state.turn!.id, cycle: 1, text: 'dog' })
    expect(driver.state.phaseEndsAt! - driver.now).toBe(FIXED_DURATIONS.ratePerGuessMs)
    driver.phaseDeadline()
    expect(driver.state.phase).toBe('PARTIAL_REVEAL')
    expect(driver.state.turn?.guesses['1']?.rating).toBe('cold')
  })

  test('ignores stale deadline callbacks from a prior phase', () => {
    const driver = new DomainDriver().startTwoPlayers()
    const stale = {
      key: 'phase',
      kind: 'phase' as const,
      at: driver.state.phaseEndsAt!,
      turnId: driver.state.turn!.id,
      phaseRevision: driver.state.phaseRevision
    }
    driver.choose()
    const before = structuredClone(driver.state)
    driver.phaseDeadline(stale)
    expect(driver.state).toEqual(before)
  })

  test('rejects role and stale-cycle violations without domain mutation', () => {
    const driver = new DomainDriver().startTwoPlayers().choose()
    const before = structuredClone(driver.state)
    driver.command('b', { type: 'beginStroke', turnId: driver.state.turn!.id, phaseRevision: driver.state.phaseRevision, strokeId: 'x', style: { color: '#000000', width: 0.01 }, point: { x: 0.5, y: 0.5 } })
    expect(driver.state).toEqual(before)
    expect(driver.lastEffects.some((effect) => effect.type === 'sendConnection')).toBe(true)
    driver.phaseDeadline()
    driver.command('b', { type: 'submitGuess', turnId: driver.state.turn!.id, cycle: 2, text: 'cat' })
    expect(driver.state.turn?.guesses).toEqual({})
  })

  test('weights final-cycle scoring symmetrically', () => {
    const driver = new DomainDriver().startTwoPlayers()
    driver.state.settings.guessRounds = 3
    driver.choose()
    driver.phaseDeadline()
    driver.state.turn!.guessCycle = 3
    driver.command('b', { type: 'submitGuess', turnId: driver.state.turn!.id, cycle: 3, text: 'cat' })
    expect(driver.state.scores['0']).toBe(0.33)
    expect(driver.state.scores['1']).toBe(0.33)
  })

  test('pauses between rounds with round totals until the host advances', () => {
    const driver = new DomainDriver().startTwoPlayers()
    driver.state.settings.rounds = 2

    driver.choose()
    driver.phaseDeadline()
    driver.command('b', { type: 'submitGuess', turnId: driver.state.turn!.id, cycle: 1, text: 'cat' })
    driver.phaseDeadline()

    driver.choose()
    driver.phaseDeadline()
    driver.command('a', { type: 'submitGuess', turnId: driver.state.turn!.id, cycle: 1, text: 'cat' })
    driver.phaseDeadline()

    expect(driver.state).toMatchObject({
      phase: 'ROUND_END',
      round: 1,
      turnsThisRound: 0,
      phaseEndsAt: null,
      scores: { 0: 2, 1: 2 },
      roundScores: { 0: 2, 1: 2 }
    })
    expect(projectPublicSnapshot(driver.state, driver.now).drawerSlot).toBeNull()

    const paused = structuredClone(driver.state)
    driver.command('b', { type: 'nextRound' })
    expect(driver.state).toEqual(paused)
    expect(driver.lastEffects).toContainEqual(expect.objectContaining({ type: 'sendConnection', connId: 'b' }))

    driver.command('a', { type: 'nextRound' })
    expect(driver.state).toMatchObject({
      phase: 'CHOOSE',
      round: 2,
      turnsThisRound: 0,
      scores: { 0: 2, 1: 2 },
      roundScores: { 0: 0, 1: 0 }
    })
    expect(driver.state.phaseEndsAt).toBeGreaterThan(driver.now)
  })
})

describe('lifecycle reducer', () => {
  test('reassigns host, reserves reconnect, and restores by token', () => {
    const driver = new DomainDriver()
    driver.join('a', 'Ada')
    const token = driver.state.slots[0]!.token
    driver.join('b', 'Ben')
    driver.disconnect('a')
    expect(driver.state.hostSlot).toBe(1)
    expect(driver.state.slots[0]?.claimableAt).toBe(driver.now + LIMITS.reconnectGraceMs)
    driver.join('a2', 'Ada', token)
    expect(driver.state.slots[0]).toMatchObject({ present: true, connId: 'a2', isHost: false })
  })

  test('enforces reconnect exclusivity and first-wins public claim', () => {
    const driver = new DomainDriver()
    driver.join('a', 'Ada')
    driver.join('b', 'Ben')
    driver.command('a', { type: 'start' })
    driver.join('s1', 'Spectator')
    driver.join('s2', 'Spectator 2')
    driver.disconnect('b')
    driver.command('s1', { type: 'claimSlot', slot: 1 })
    expect(driver.state.slots[1]?.present).toBe(false)
    driver.now += LIMITS.reconnectGraceMs
    driver.command('s1', { type: 'claimSlot', slot: 1 })
    const inheritedToken = driver.state.slots[1]?.token
    driver.command('s2', { type: 'claimSlot', slot: 1 })
    expect(driver.state.slots[1]).toMatchObject({ present: true, connId: 's1', token: inheritedToken })
  })

  test('suspends and resumes an active drawer with remaining time', () => {
    const driver = new DomainDriver().startTwoPlayers()
    const token = driver.state.slots[0]!.token
    const remaining = driver.state.phaseEndsAt! - driver.now
    driver.disconnect('a')
    expect(driver.state.phase).toBe('SUSPENDED')
    expect(driver.state.suspension?.priorPhase).toBe('CHOOSE')
    driver.now += 2_000
    driver.join('a2', 'Ada', token)
    expect(driver.state.phase).toBe('CHOOSE')
    expect(driver.state.phaseEndsAt! - driver.now).toBe(remaining)
  })

  test('aborts drawer turn after suspension grace', () => {
    const driver = new DomainDriver().startTwoPlayers()
    driver.disconnect('a')
    driver.phaseDeadline()
    expect(driver.state.phase).toBe('CHOOSE')
    expect(driver.state.turnsThisRound).toBe(1)
    expect(driver.state.participantSlots[driver.state.currentDrawerPosition]).toBe(1)
  })

  test('inherits score on claim and supports sole-host force stop and play again', () => {
    const driver = new DomainDriver().startTwoPlayers()
    driver.state.scores['1'] = 2.5
    driver.join('s', 'Sid')
    driver.disconnect('b')
    driver.now += LIMITS.reconnectGraceMs
    driver.command('s', { type: 'claimSlot', slot: 1 })
    expect(driver.state.scores['1']).toBe(2.5)
    driver.disconnect('s')
    driver.command('a', { type: 'forceStop' })
    expect(driver.state.phase).toBe('LOBBY')
    driver.state.phase = 'GAME_END'
    driver.command('a', { type: 'playAgain' })
    expect(driver.state.phase).toBe('LOBBY')
    expect(driver.state.slots).toHaveLength(2)
  })
})

describe('drawing reducer', () => {
  test('retains ordered chunks and relays without drawer echo', () => {
    const driver = new DomainDriver().startTwoPlayers().choose()
    const turnId = driver.state.turn!.id
    const phaseRevision = driver.state.phaseRevision
    driver.command('a', { type: 'beginStroke', turnId, phaseRevision, strokeId: 'stroke', style: { color: '#112233', width: 0.02 }, point: { x: 0.1, y: 0.2 } })
    driver.command('a', { type: 'appendStroke', turnId, phaseRevision, strokeId: 'stroke', points: [{ x: 0.3, y: 0.4 }] })
    driver.command('a', { type: 'endStroke', turnId, phaseRevision, strokeId: 'stroke', points: [{ x: 0.5, y: 0.6 }] })
    expect(driver.state.turn?.drawing[0]).toMatchObject({ complete: true, points: [{ x: 0.1, y: 0.2 }, { x: 0.3, y: 0.4 }, { x: 0.5, y: 0.6 }] })
    expect(driver.lastEffects).toContainEqual(expect.objectContaining({ type: 'broadcast', excludeSlot: 0 }))
    expect(projectPublicSnapshot(driver.state, driver.now).drawing).toHaveLength(1)
  })

  test('enforces rate and point ceilings', () => {
    const driver = new DomainDriver().startTwoPlayers().choose()
    const turnId = driver.state.turn!.id
    const phaseRevision = driver.state.phaseRevision
    driver.state.turn!.pointCount = LIMITS.turnPoints
    driver.command('a', { type: 'beginStroke', turnId, phaseRevision, strokeId: 'full', style: { color: '#112233', width: 0.02 }, point: { x: 0.1, y: 0.2 } })
    expect(driver.state.turn?.drawing).toHaveLength(0)
  })

  test('discards an aborted drawer drawing', () => {
    const driver = new DomainDriver().startTwoPlayers().choose()
    driver.command('a', { type: 'beginStroke', turnId: driver.state.turn!.id, phaseRevision: driver.state.phaseRevision, strokeId: 'partial', style: { color: '#112233', width: 0.02 }, point: { x: 0.1, y: 0.2 } })
    expect(driver.state.turn?.drawing).toHaveLength(1)
    driver.disconnect('a')
    driver.phaseDeadline()
    expect(driver.state.turn?.drawing).toEqual([])
  })
})
