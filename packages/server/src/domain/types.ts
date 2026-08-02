import type {
  ClientCommand,
  DrawerPrivateMessage,
  GameSettings,
  Phase,
  PublicLiveMessage,
  PublicRevealItem,
  Rating,
  SlotTargetedMessage,
  Stroke,
  TurnRevealMessage
} from '@quickdraw/shared'

export type ConnectionId = string

export interface InternalSlot {
  index: number
  name: string
  connId: ConnectionId | null
  present: boolean
  token: string
  isHost: boolean
  disconnectedAt: number | null
  claimableAt: number | null
}

export interface InternalGuess {
  slot: number
  text: string
  rating: Rating | null
  correct: boolean
  automatic: boolean
}

export interface StrokeRateWindow {
  startedAt: number
  messages: number
}

export interface InternalTurn {
  id: number
  wordOptions: [string, string, string]
  word: string | null
  drawing: Stroke[]
  pointCount: number
  guessCycle: number
  guesses: Record<string, InternalGuess>
  correctSlots: number[]
  partialReveal: PublicRevealItem[]
  typedHint: string | null
  strokeRateByConnection: Record<ConnectionId, StrokeRateWindow>
}

export interface DrawerSuspension {
  priorPhase: Phase
  remainingMs: number
  graceEndsAt: number
}

export interface InternalGameState {
  phase: Phase
  settings: GameSettings
  slots: InternalSlot[]
  spectators: ConnectionId[]
  hostSlot: number | null
  participantSlots: number[]
  firstDrawerPosition: number
  currentDrawerPosition: number
  round: number
  turnsThisRound: number
  scores: Record<string, number>
  roundScores: Record<string, number>
  turn: InternalTurn | null
  nextTurnId: number
  phaseRevision: number
  phaseEndsAt: number | null
  suspension: DrawerSuspension | null
  usedWords: string[]
}

export type DeadlineKind = 'phase' | 'slotGrace'

export interface DomainDeadline {
  key: string
  kind: DeadlineKind
  at: number
  turnId: number
  phaseRevision: number
  slot?: number
}

export interface EventEnvironment {
  now: number
  newToken: string
  randomIndex: number
  wordOptions: [string, string, string]
}

export type DomainEvent =
  | ({ type: 'connect'; connId: ConnectionId } & EventEnvironment)
  | ({ type: 'disconnect'; connId: ConnectionId } & EventEnvironment)
  | ({ type: 'command'; connId: ConnectionId; command: ClientCommand } & EventEnvironment)
  | ({ type: 'deadline'; deadline: DomainDeadline } & EventEnvironment)

export type DomainEffect =
  | { type: 'broadcast'; message: PublicLiveMessage; excludeSlot?: number }
  | { type: 'sendConnection'; connId: ConnectionId; message: SlotTargetedMessage }
  | { type: 'sendDrawer'; slot: number; message: DrawerPrivateMessage }
  | { type: 'reveal'; message: TurnRevealMessage }
  | { type: 'syncAll' }
  | { type: 'scheduleDeadline'; deadline: DomainDeadline }
  | { type: 'cancelDeadline'; key: string }
  | { type: 'unbindConnection'; connId: ConnectionId }

export interface Reduction {
  state: InternalGameState
  effects: DomainEffect[]
}

export const currentDrawerSlot = (state: InternalGameState): number | null =>
  state.participantSlots[state.currentDrawerPosition] ?? null

export const findSlotByConnection = (state: InternalGameState, connId: ConnectionId) =>
  state.slots.find((slot) => slot.connId === connId) ?? null

export const isSpectatorConnection = (state: InternalGameState, connId: ConnectionId) =>
  state.spectators.includes(connId)
