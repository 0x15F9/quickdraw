import { Type as t, type Static, type TSchema } from '@sinclair/typebox'
import { Value } from '@sinclair/typebox/value'

const strict = { additionalProperties: false } as const
const object = <T extends Record<string, TSchema>>(properties: T) => t.Object(properties, strict)
const literalUnion = <T extends readonly [string, ...string[]]>(values: T) =>
  t.Union(values.map((value) => t.Literal(value)))

export const LIMITS = {
  maxPlayers: 8,
  nameLength: 24,
  guessLength: 80,
  hintLength: 80,
  strokeChunkPoints: 64,
  turnPoints: 20_000,
  strokeIdLength: 48,
  reconnectGraceMs: 20_000,
  strokeMessagesPerSecond: 30
} as const

export const FIXED_DURATIONS = {
  ratePerGuessMs: 10_000,
  partialRevealMs: 4_000,
  turnRevealMs: 5_000,
  bonusDrawMs: 5_000,
  typedHintMs: 8_000
} as const

export const PhaseSchema = literalUnion([
  'LOBBY',
  'CHOOSE',
  'DRAW',
  'GUESS',
  'RATE',
  'PARTIAL_REVEAL',
  'HINT',
  'TURN_REVEAL',
  'ROUND_END',
  'GAME_END',
  'SUSPENDED'
] as const)
export type Phase = Static<typeof PhaseSchema>

export const RatingSchema = literalUnion(['cold', 'warm', 'hot'] as const)
export type Rating = Static<typeof RatingSchema>

export const HintModeSchema = literalUnion(['none', 'bonusDraw', 'typedSteer'] as const)
export type HintMode = Static<typeof HintModeSchema>

export const SettingsSchema = object({
  rounds: t.Integer({ minimum: 1, maximum: 5, default: 3 }),
  chooseSec: t.Integer({ minimum: 2, maximum: 30, default: 2 }),
  drawSec: t.Integer({ minimum: 3, maximum: 60, default: 5 }),
  guessSec: t.Integer({ minimum: 5, maximum: 60, default: 15 }),
  guessRounds: t.Integer({ minimum: 1, maximum: 5, default: 3 }),
  hintMode: HintModeSchema
})
export type GameSettings = Static<typeof SettingsSchema>

export const DEFAULT_SETTINGS: GameSettings = {
  rounds: 3,
  chooseSec: 2,
  drawSec: 5,
  guessSec: 15,
  guessRounds: 3,
  hintMode: 'bonusDraw'
}

export const PointSchema = object({
  x: t.Number({ minimum: 0, maximum: 1 }),
  y: t.Number({ minimum: 0, maximum: 1 })
})
export type Point = Static<typeof PointSchema>

export const StrokeStyleSchema = object({
  color: t.String({ pattern: '^#[0-9a-fA-F]{6}$', maxLength: 7 }),
  width: t.Number({ minimum: 0.001, maximum: 0.1 })
})
export type StrokeStyle = Static<typeof StrokeStyleSchema>

export const StrokeSchema = object({
  id: t.String({ minLength: 1, maxLength: LIMITS.strokeIdLength }),
  color: t.String({ pattern: '^#[0-9a-fA-F]{6}$', maxLength: 7 }),
  width: t.Number({ minimum: 0.001, maximum: 0.1 }),
  points: t.Array(PointSchema, { minItems: 1, maxItems: LIMITS.turnPoints }),
  complete: t.Boolean()
})
export type Stroke = Static<typeof StrokeSchema>

export const PublicSlotSchema = object({
  index: t.Integer({ minimum: 0, maximum: LIMITS.maxPlayers - 1 }),
  name: t.String({ minLength: 1, maxLength: LIMITS.nameLength }),
  present: t.Boolean(),
  isHost: t.Boolean(),
  claimable: t.Boolean(),
  score: t.Number(),
  roundScore: t.Number()
})
export type PublicSlot = Static<typeof PublicSlotSchema>

export const RatedRevealSchema = object({
  kind: t.Literal('rated'),
  slot: t.Integer({ minimum: 0, maximum: LIMITS.maxPlayers - 1 }),
  text: t.String({ maxLength: LIMITS.guessLength }),
  rating: RatingSchema,
  redacted: t.Boolean()
})
export const CorrectRevealSchema = object({
  kind: t.Literal('correct'),
  slot: t.Integer({ minimum: 0, maximum: LIMITS.maxPlayers - 1 })
})
export const PublicRevealItemSchema = t.Union([RatedRevealSchema, CorrectRevealSchema])
export type PublicRevealItem = Static<typeof PublicRevealItemSchema>

export const PublicSnapshotSchema = object({
  phase: PhaseSchema,
  settings: SettingsSchema,
  slots: t.Array(PublicSlotSchema, { maxItems: LIMITS.maxPlayers }),
  spectatorCount: t.Integer({ minimum: 0 }),
  hostSlot: t.Union([t.Integer({ minimum: 0, maximum: LIMITS.maxPlayers - 1 }), t.Null()]),
  participantSlots: t.Array(t.Integer({ minimum: 0, maximum: LIMITS.maxPlayers - 1 }), {
    maxItems: LIMITS.maxPlayers
  }),
  drawerSlot: t.Union([t.Integer({ minimum: 0, maximum: LIMITS.maxPlayers - 1 }), t.Null()]),
  round: t.Integer({ minimum: 0 }),
  turnsThisRound: t.Integer({ minimum: 0 }),
  turnId: t.Integer({ minimum: 0 }),
  phaseRevision: t.Integer({ minimum: 0 }),
  phaseEndsAt: t.Union([t.Number(), t.Null()]),
  guessCycle: t.Integer({ minimum: 0 }),
  submittedSlots: t.Array(t.Integer({ minimum: 0, maximum: LIMITS.maxPlayers - 1 }), {
    maxItems: LIMITS.maxPlayers
  }),
  correctSlots: t.Array(t.Integer({ minimum: 0, maximum: LIMITS.maxPlayers - 1 }), {
    maxItems: LIMITS.maxPlayers
  }),
  drawing: t.Array(StrokeSchema),
  partialReveal: t.Array(PublicRevealItemSchema, { maxItems: LIMITS.maxPlayers }),
  typedHint: t.Union([t.String({ maxLength: LIMITS.hintLength }), t.Null()]),
  revealedWord: t.Union([t.String({ maxLength: 80 }), t.Null()]),
  suspendedPhase: t.Union([PhaseSchema, t.Null()])
})
export type PublicSnapshot = Static<typeof PublicSnapshotSchema>

const NameSchema = t.String({ minLength: 1, maxLength: LIMITS.nameLength })
const TokenSchema = t.String({ minLength: 16, maxLength: 128 })
const TurnIdSchema = t.Integer({ minimum: 1 })
const CycleSchema = t.Integer({ minimum: 1, maximum: 5 })
const StrokeIdSchema = t.String({ minLength: 1, maxLength: LIMITS.strokeIdLength })

export const ClientCommandSchema = t.Union([
  object({ type: t.Literal('join'), name: NameSchema, token: t.Optional(TokenSchema) }),
  object({ type: t.Literal('setName'), name: NameSchema }),
  object({
    type: t.Literal('claimSlot'),
    slot: t.Integer({ minimum: 0, maximum: LIMITS.maxPlayers - 1 }),
    token: t.Optional(TokenSchema)
  }),
  object({ type: t.Literal('setSettings'), settings: SettingsSchema }),
  object({ type: t.Literal('start') }),
  object({ type: t.Literal('chooseWord'), turnId: TurnIdSchema, optionIndex: t.Integer({ minimum: 0, maximum: 2 }) }),
  object({
    type: t.Literal('beginStroke'),
    turnId: TurnIdSchema,
    phaseRevision: t.Integer({ minimum: 1 }),
    strokeId: StrokeIdSchema,
    style: StrokeStyleSchema,
    point: PointSchema
  }),
  object({
    type: t.Literal('appendStroke'),
    turnId: TurnIdSchema,
    phaseRevision: t.Integer({ minimum: 1 }),
    strokeId: StrokeIdSchema,
    points: t.Array(PointSchema, { minItems: 1, maxItems: LIMITS.strokeChunkPoints })
  }),
  object({
    type: t.Literal('endStroke'),
    turnId: TurnIdSchema,
    phaseRevision: t.Integer({ minimum: 1 }),
    strokeId: StrokeIdSchema,
    points: t.Array(PointSchema, { maxItems: LIMITS.strokeChunkPoints })
  }),
  object({ type: t.Literal('submitGuess'), turnId: TurnIdSchema, cycle: CycleSchema, text: t.String({ minLength: 1, maxLength: LIMITS.guessLength }) }),
  object({ type: t.Literal('rateGuess'), turnId: TurnIdSchema, cycle: CycleSchema, slot: t.Integer({ minimum: 0, maximum: 7 }), rating: RatingSchema }),
  object({ type: t.Literal('confirmCorrect'), turnId: TurnIdSchema, cycle: CycleSchema, slot: t.Integer({ minimum: 0, maximum: 7 }) }),
  object({ type: t.Literal('submitHint'), turnId: TurnIdSchema, cycle: CycleSchema, text: t.String({ minLength: 1, maxLength: LIMITS.hintLength }) }),
  object({ type: t.Literal('leave') }),
  object({ type: t.Literal('forceStop') }),
  object({ type: t.Literal('playAgain') }),
  object({ type: t.Literal('nextRound') }),
  object({ type: t.Literal('resync') })
])
export type ClientCommand = Static<typeof ClientCommandSchema>

export const PublicLiveMessageSchema = t.Union([
  object({ type: t.Literal('snapshot'), snapshot: PublicSnapshotSchema }),
  object({ type: t.Literal('strokeRelay'), turnId: TurnIdSchema, stroke: StrokeSchema }),
  object({ type: t.Literal('phaseChanged'), phase: PhaseSchema, turnId: t.Integer({ minimum: 0 }), phaseRevision: t.Integer({ minimum: 0 }), endsAt: t.Union([t.Number(), t.Null()]) }),
  object({ type: t.Literal('guessSubmitted'), cycle: CycleSchema, slot: t.Integer({ minimum: 0, maximum: 7 }) }),
  object({ type: t.Literal('typedHint'), cycle: CycleSchema, text: t.String({ maxLength: LIMITS.hintLength }) }),
  object({ type: t.Literal('hostChanged'), slot: t.Integer({ minimum: 0, maximum: 7 }) }),
  object({ type: t.Literal('slotMissing'), slot: t.Integer({ minimum: 0, maximum: 7 }), claimableAt: t.Number() })
])
export type PublicLiveMessage = Static<typeof PublicLiveMessageSchema>

export const SlotTargetedMessageSchema = t.Union([
  object({
    type: t.Literal('welcome'),
    actor: literalUnion(['slot', 'spectator'] as const),
    slot: t.Union([t.Integer({ minimum: 0, maximum: 7 }), t.Null()]),
    token: t.Optional(TokenSchema)
  }),
  object({ type: t.Literal('error'), code: t.String({ maxLength: 48 }), message: t.String({ maxLength: 180 }) })
])
export type SlotTargetedMessage = Static<typeof SlotTargetedMessageSchema>

export const DrawerGuessSchema = object({
  slot: t.Integer({ minimum: 0, maximum: 7 }),
  text: t.String({ maxLength: LIMITS.guessLength }),
  rating: t.Union([RatingSchema, t.Null()]),
  correct: t.Boolean(),
  automatic: t.Boolean()
})
export type DrawerGuess = Static<typeof DrawerGuessSchema>

export const DrawerPrivateMessageSchema = t.Union([
  object({ type: t.Literal('wordOptions'), turnId: TurnIdSchema, options: t.Tuple([t.String(), t.String(), t.String()]) }),
  object({
    type: t.Literal('drawerState'),
    turnId: TurnIdSchema,
    word: t.Union([t.String({ maxLength: 80 }), t.Null()]),
    options: t.Array(t.String({ maxLength: 80 }), { maxItems: 3 }),
    guesses: t.Array(DrawerGuessSchema, { maxItems: LIMITS.maxPlayers })
  })
])
export type DrawerPrivateMessage = Static<typeof DrawerPrivateMessageSchema>

export const TurnRevealMessageSchema = object({
  type: t.Literal('turnReveal'),
  turnId: TurnIdSchema,
  word: t.String({ maxLength: 80 }),
  reveals: t.Array(PublicRevealItemSchema, { maxItems: LIMITS.maxPlayers }),
  scores: t.Record(t.String({ pattern: '^[0-7]$' }), t.Number())
})
export type TurnRevealMessage = Static<typeof TurnRevealMessageSchema>

export const ServerMessageSchema = t.Union([
  PublicLiveMessageSchema,
  SlotTargetedMessageSchema,
  DrawerPrivateMessageSchema,
  TurnRevealMessageSchema
])
export type ServerMessage = Static<typeof ServerMessageSchema>

export const isClientCommand = (value: unknown): value is ClientCommand => Value.Check(ClientCommandSchema, value)
export const isServerMessage = (value: unknown): value is ServerMessage => Value.Check(ServerMessageSchema, value)
export const isGameSettings = (value: unknown): value is GameSettings => Value.Check(SettingsSchema, value)
