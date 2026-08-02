import type {
  DrawerPrivateMessage,
  PublicRevealItem,
  PublicSnapshot,
  TurnRevealMessage
} from '@quickdraw/shared'
import { containsCanonicalWord } from './normalize'
import { currentDrawerSlot, type InternalGameState, type InternalGuess } from './types'

const safeReveal = (guess: InternalGuess, word: string | null): PublicRevealItem => {
  if (guess.correct) return { kind: 'correct', slot: guess.slot }
  const redacted = word !== null && containsCanonicalWord(guess.text, word)
  return {
    kind: 'rated',
    slot: guess.slot,
    text: redacted ? '[redacted]' : guess.text,
    rating: guess.rating ?? 'cold',
    redacted
  }
}

export const projectPartialReveal = (state: InternalGameState): PublicRevealItem[] => {
  if (!state.turn) return []
  return Object.values(state.turn.guesses)
    .sort((a, b) => a.slot - b.slot)
    .map((guess) => safeReveal(guess, state.turn?.word ?? null))
}

export const projectPublicSnapshot = (state: InternalGameState, now: number): PublicSnapshot => ({
  phase: state.phase,
  settings: { ...state.settings },
  slots: state.slots.map((slot) => ({
    index: slot.index,
    name: slot.name,
    present: slot.present,
    isHost: slot.isHost,
    claimable: !slot.present && slot.claimableAt !== null && slot.claimableAt <= now,
    score: state.scores[String(slot.index)] ?? 0,
    roundScore: state.roundScores[String(slot.index)] ?? 0
  })),
  spectatorCount: state.spectators.length,
  hostSlot: state.hostSlot,
  participantSlots: [...state.participantSlots],
  drawerSlot: ['LOBBY', 'ROUND_END', 'GAME_END'].includes(state.phase) ? null : currentDrawerSlot(state),
  round: state.round,
  turnsThisRound: state.turnsThisRound,
  turnId: state.turn?.id ?? 0,
  phaseRevision: state.phaseRevision,
  phaseEndsAt: state.phaseEndsAt,
  guessCycle: state.turn?.guessCycle ?? 0,
  submittedSlots: state.turn ? Object.values(state.turn.guesses).map((guess) => guess.slot).sort((a, b) => a - b) : [],
  correctSlots: state.turn ? [...state.turn.correctSlots].sort((a, b) => a - b) : [],
  drawing: state.turn ? structuredClone(state.turn.drawing) : [],
  partialReveal: state.phase === 'PARTIAL_REVEAL' || state.phase === 'TURN_REVEAL' ? projectPartialReveal(state) : [],
  typedHint: state.turn?.typedHint ?? null,
  revealedWord: state.phase === 'TURN_REVEAL' ? state.turn?.word ?? null : null,
  suspendedPhase: state.suspension?.priorPhase ?? null
})

export const projectDrawerState = (state: InternalGameState): DrawerPrivateMessage | null => {
  if (!state.turn) return null
  return {
    type: 'drawerState',
    turnId: state.turn.id,
    word: state.turn.word,
    options: [...state.turn.wordOptions],
    guesses: Object.values(state.turn.guesses)
      .sort((a, b) => a.slot - b.slot)
      .map((guess) => ({ ...guess }))
  }
}

export const projectTurnReveal = (state: InternalGameState): TurnRevealMessage | null => {
  if (!state.turn?.word) return null
  return {
    type: 'turnReveal',
    turnId: state.turn.id,
    word: state.turn.word,
    reveals: projectPartialReveal(state),
    scores: { ...state.scores }
  }
}
