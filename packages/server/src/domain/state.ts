import { DEFAULT_SETTINGS } from '@quickdraw/shared'
import type { DomainDeadline, DomainEffect, InternalGameState } from './types'

export const createInitialState = (): InternalGameState => ({
  phase: 'LOBBY',
  settings: { ...DEFAULT_SETTINGS },
  slots: [],
  spectators: [],
  hostSlot: null,
  participantSlots: [],
  firstDrawerPosition: 0,
  currentDrawerPosition: 0,
  round: 0,
  turnsThisRound: 0,
  scores: {},
  roundScores: {},
  turn: null,
  nextTurnId: 1,
  phaseRevision: 0,
  phaseEndsAt: null,
  suspension: null,
  usedWords: []
})

export const phaseDeadlineKey = () => 'phase'
export const slotDeadlineKey = (slot: number) => `slot:${slot}`

export const enterPhase = (
  state: InternalGameState,
  phase: InternalGameState['phase'],
  now: number,
  durationMs: number | null
): DomainEffect[] => {
  state.phase = phase
  state.phaseRevision += 1
  state.phaseEndsAt = durationMs === null ? null : now + Math.max(0, durationMs)

  const effects: DomainEffect[] = [{ type: 'cancelDeadline', key: phaseDeadlineKey() }]
  if (state.phaseEndsAt !== null) {
    const deadline: DomainDeadline = {
      key: phaseDeadlineKey(),
      kind: 'phase',
      at: state.phaseEndsAt,
      turnId: state.turn?.id ?? 0,
      phaseRevision: state.phaseRevision
    }
    effects.push({ type: 'scheduleDeadline', deadline })
  }
  effects.push({
    type: 'broadcast',
    message: {
      type: 'phaseChanged',
      phase,
      turnId: state.turn?.id ?? 0,
      phaseRevision: state.phaseRevision,
      endsAt: state.phaseEndsAt
    }
  })
  return effects
}
