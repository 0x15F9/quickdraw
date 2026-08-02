import {
  FIXED_DURATIONS,
  LIMITS,
  isGameSettings,
  type ClientCommand,
  type Phase,
  type Point,
  type Rating,
  type Stroke
} from '@quickdraw/shared'
import { containsCanonicalWord, isExactCanonicalGuess, normalizeText } from './normalize'
import { projectPartialReveal, projectTurnReveal } from './projection'
import { enterPhase, phaseDeadlineKey, slotDeadlineKey } from './state'
import {
  currentDrawerSlot,
  findSlotByConnection,
  type ConnectionId,
  type DomainEffect,
  type DomainEvent,
  type EventEnvironment,
  type InternalGameState,
  type InternalGuess,
  type InternalSlot,
  type InternalTurn,
  type Reduction
} from './types'

const clone = (state: InternalGameState): InternalGameState => structuredClone(state)
const scoreKey = (slot: number) => String(slot)

const error = (effects: DomainEffect[], connId: ConnectionId, code: string, message: string) => {
  effects.push({ type: 'sendConnection', connId, message: { type: 'error', code, message } })
}

const removeSpectator = (state: InternalGameState, connId: ConnectionId) => {
  state.spectators = state.spectators.filter((id) => id !== connId)
}

const ensureSpectator = (state: InternalGameState, connId: ConnectionId) => {
  if (!findSlotByConnection(state, connId) && !state.spectators.includes(connId)) state.spectators.push(connId)
}

const presentParticipants = (state: InternalGameState) =>
  state.participantSlots.filter((index) => state.slots[index]?.present)

const eligibleGuessers = (state: InternalGameState) => {
  const drawer = currentDrawerSlot(state)
  const correct = new Set(state.turn?.correctSlots ?? [])
  return presentParticipants(state).filter((slot) => slot !== drawer && !correct.has(slot))
}

const everyEligibleSubmitted = (state: InternalGameState) => {
  const guesses = state.turn?.guesses ?? {}
  return eligibleGuessers(state).every((slot) => guesses[scoreKey(slot)] !== undefined)
}

const everyPresentGuesserCorrect = (state: InternalGameState) => {
  const drawer = currentDrawerSlot(state)
  const correct = new Set(state.turn?.correctSlots ?? [])
  return presentParticipants(state).filter((slot) => slot !== drawer).every((slot) => correct.has(slot))
}

const assignHost = (state: InternalGameState, previousHost: number | null, effects: DomainEffect[]) => {
  const candidates = state.slots.filter((slot) => slot.present).map((slot) => slot.index).sort((a, b) => a - b)
  for (const slot of state.slots) slot.isHost = false
  if (candidates.length === 0) {
    state.hostSlot = null
    return
  }
  const next = previousHost === null
    ? candidates[0]!
    : candidates.find((slot) => slot > previousHost) ?? candidates[0]!
  state.hostSlot = next
  const slot = state.slots[next]
  if (slot) slot.isHost = true
  effects.push({ type: 'broadcast', message: { type: 'hostChanged', slot: next } })
}

const awardCorrect = (state: InternalGameState, slot: number) => {
  const turn = state.turn
  const drawer = currentDrawerSlot(state)
  if (!turn || drawer === null || turn.correctSlots.includes(slot)) return
  turn.correctSlots.push(slot)
  const award = Math.round(((state.settings.guessRounds - turn.guessCycle + 1) / state.settings.guessRounds) * 100) / 100
  state.scores[scoreKey(slot)] = Math.round(((state.scores[scoreKey(slot)] ?? 0) + award) * 100) / 100
  state.scores[scoreKey(drawer)] = Math.round(((state.scores[scoreKey(drawer)] ?? 0) + award) * 100) / 100
  state.roundScores[scoreKey(slot)] = Math.round(((state.roundScores[scoreKey(slot)] ?? 0) + award) * 100) / 100
  state.roundScores[scoreKey(drawer)] = Math.round(((state.roundScores[scoreKey(drawer)] ?? 0) + award) * 100) / 100
}

const makeTurn = (state: InternalGameState, options: [string, string, string]): InternalTurn => {
  const turn: InternalTurn = {
    id: state.nextTurnId,
    wordOptions: options,
    word: null,
    drawing: [],
    pointCount: 0,
    guessCycle: 0,
    guesses: {},
    correctSlots: [],
    partialReveal: [],
    typedHint: null,
    strokeRateByConnection: {}
  }
  state.nextTurnId += 1
  return turn
}

const startTurn = (state: InternalGameState, env: EventEnvironment, effects: DomainEffect[]) => {
  state.turn = makeTurn(state, env.wordOptions)
  state.suspension = null
  effects.push(...enterPhase(state, 'CHOOSE', env.now, state.settings.chooseSec * 1000))
  const drawer = currentDrawerSlot(state)
  if (drawer !== null) {
    effects.push({
      type: 'sendDrawer',
      slot: drawer,
      message: { type: 'wordOptions', turnId: state.turn.id, options: state.turn.wordOptions }
    })
  }
}

const enterGuess = (state: InternalGameState, env: EventEnvironment, effects: DomainEffect[]) => {
  if (!state.turn) return
  state.turn.guessCycle += 1
  state.turn.guesses = {}
  state.turn.partialReveal = []
  effects.push(...enterPhase(state, 'GUESS', env.now, state.settings.guessSec * 1000))
}

const suspendDrawerPhase = (
  state: InternalGameState,
  env: EventEnvironment,
  effects: DomainEffect[],
  priorPhase = state.phase,
  remainingMs = Math.max(0, (state.phaseEndsAt ?? env.now) - env.now)
) => {
  state.suspension = {
    priorPhase,
    remainingMs,
    graceEndsAt: env.now + LIMITS.reconnectGraceMs
  }
  effects.push(...enterPhase(state, 'SUSPENDED', env.now, LIMITS.reconnectGraceMs))
}

const enterPartialReveal = (state: InternalGameState, env: EventEnvironment, effects: DomainEffect[]) => {
  if (!state.turn) return
  state.turn.partialReveal = projectPartialReveal(state)
  effects.push(...enterPhase(state, 'PARTIAL_REVEAL', env.now, FIXED_DURATIONS.partialRevealMs))
}

const enterRate = (state: InternalGameState, env: EventEnvironment, effects: DomainEffect[]) => {
  const turn = state.turn
  if (!turn) return
  const guesses = Object.values(turn.guesses)
  if (guesses.length === 0 || guesses.every((guess) => guess.correct || guess.rating !== null)) {
    enterPartialReveal(state, env, effects)
    return
  }
  const drawer = currentDrawerSlot(state)
  if (drawer === null || !state.slots[drawer]?.present) {
    suspendDrawerPhase(state, env, effects, 'RATE', FIXED_DURATIONS.ratePerGuessMs * guesses.length)
    return
  }
  effects.push(...enterPhase(state, 'RATE', env.now, FIXED_DURATIONS.ratePerGuessMs * guesses.length))
}

const enterTurnReveal = (state: InternalGameState, env: EventEnvironment, effects: DomainEffect[]) => {
  effects.push(...enterPhase(state, 'TURN_REVEAL', env.now, FIXED_DURATIONS.turnRevealMs))
  const message = projectTurnReveal(state)
  if (message) effects.push({ type: 'reveal', message })
}

const finishGuessPhase = (state: InternalGameState, env: EventEnvironment, effects: DomainEffect[]) => {
  if (everyPresentGuesserCorrect(state)) enterTurnReveal(state, env, effects)
  else enterRate(state, env, effects)
}

const enterHintOrNextGuess = (state: InternalGameState, env: EventEnvironment, effects: DomainEffect[]) => {
  if (state.settings.hintMode === 'none') {
    enterGuess(state, env, effects)
    return
  }
  const drawer = currentDrawerSlot(state)
  const duration = state.settings.hintMode === 'bonusDraw' ? FIXED_DURATIONS.bonusDrawMs : FIXED_DURATIONS.typedHintMs
  if (drawer === null || !state.slots[drawer]?.present) {
    suspendDrawerPhase(state, env, effects, 'HINT', duration)
    return
  }
  effects.push(...enterPhase(state, 'HINT', env.now, duration))
}

const finishOpportunity = (state: InternalGameState) => {
  state.turnsThisRound += 1
  return state.turnsThisRound >= state.participantSlots.length
}

const finishRound = (state: InternalGameState, env: EventEnvironment, effects: DomainEffect[]) => {
  state.turnsThisRound = 0
  if (state.round >= state.settings.rounds) effects.push(...enterPhase(state, 'GAME_END', env.now, null))
  else effects.push(...enterPhase(state, 'ROUND_END', env.now, null))
}

const advanceToNextPresentDrawer = (state: InternalGameState, env: EventEnvironment, effects: DomainEffect[]) => {
  let checked = 0
  while (checked < state.participantSlots.length) {
    state.currentDrawerPosition = (state.currentDrawerPosition + 1) % state.participantSlots.length
    const nextSlot = currentDrawerSlot(state)
    if (nextSlot !== null && state.slots[nextSlot]?.present) {
      startTurn(state, env, effects)
      return
    }
    if (finishOpportunity(state)) {
      finishRound(state, env, effects)
      return
    }
    checked += 1
  }
  finishRound(state, env, effects)
}

const advanceTurn = (state: InternalGameState, env: EventEnvironment, effects: DomainEffect[]) => {
  state.turn = null
  state.suspension = null
  if (state.participantSlots.length === 0) {
    effects.push(...enterPhase(state, 'GAME_END', env.now, null))
    return
  }
  if (finishOpportunity(state)) {
    finishRound(state, env, effects)
    return
  }
  advanceToNextPresentDrawer(state, env, effects)
}

const resetToLobby = (state: InternalGameState, env: EventEnvironment, effects: DomainEffect[]) => {
  state.participantSlots = []
  state.firstDrawerPosition = 0
  state.currentDrawerPosition = 0
  state.round = 0
  state.turnsThisRound = 0
  state.turn = null
  state.suspension = null
  state.usedWords = []
  effects.push(...enterPhase(state, 'LOBBY', env.now, null))
}

const validTurnCommand = (
  state: InternalGameState,
  command: { turnId: number; cycle?: number },
  connId: string,
  effects: DomainEffect[]
) => {
  if (!state.turn || command.turnId !== state.turn.id) {
    error(effects, connId, 'stale_turn', 'That action belongs to an earlier turn.')
    return false
  }
  if (command.cycle !== undefined && command.cycle !== state.turn.guessCycle) {
    error(effects, connId, 'stale_cycle', 'That action belongs to an earlier guess cycle.')
    return false
  }
  return true
}

const chooseWord = (state: InternalGameState, optionIndex: number, env: EventEnvironment, effects: DomainEffect[]) => {
  if (!state.turn) return
  state.turn.word = state.turn.wordOptions[optionIndex] ?? state.turn.wordOptions[0]
  const normalized = normalizeText(state.turn.word)
  if (!state.usedWords.includes(normalized)) state.usedWords.push(normalized)
  effects.push(...enterPhase(state, 'DRAW', env.now, state.settings.drawSec * 1000))
}

const validDrawer = (state: InternalGameState, connId: string, effects: DomainEffect[]) => {
  const actor = findSlotByConnection(state, connId)
  if (!actor || actor.index !== currentDrawerSlot(state)) {
    error(effects, connId, 'drawer_only', 'Only the active drawer can do that.')
    return null
  }
  return actor
}

const completeRatingIfReady = (state: InternalGameState, env: EventEnvironment, effects: DomainEffect[]) => {
  if (state.turn && Object.values(state.turn.guesses).every((guess) => guess.correct || guess.rating !== null)) {
    enterPartialReveal(state, env, effects)
  }
}

const finitePoint = (point: Point) =>
  Number.isFinite(point.x) && Number.isFinite(point.y) && point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1

const drawingAllowed = (state: InternalGameState) =>
  state.phase === 'DRAW' || (state.phase === 'HINT' && state.settings.hintMode === 'bonusDraw')

const consumeStrokeRate = (state: InternalGameState, connId: string, now: number) => {
  if (!state.turn) return false
  const current = state.turn.strokeRateByConnection[connId]
  if (!current || now - current.startedAt >= 1000) {
    state.turn.strokeRateByConnection[connId] = { startedAt: now, messages: 1 }
    return true
  }
  if (current.messages >= LIMITS.strokeMessagesPerSecond) return false
  current.messages += 1
  return true
}

const validateStrokeAction = (
  state: InternalGameState,
  connId: string,
  command: Extract<ClientCommand, { type: 'beginStroke' | 'appendStroke' | 'endStroke' }>,
  env: EventEnvironment,
  effects: DomainEffect[]
) => {
  if (!validTurnCommand(state, command, connId, effects)) return false
  if (!validDrawer(state, connId, effects)) return false
  if (!drawingAllowed(state) || command.phaseRevision !== state.phaseRevision) {
    error(effects, connId, 'drawing_closed', 'Drawing is not available in this phase.')
    return false
  }
  if (!consumeStrokeRate(state, connId, env.now)) {
    error(effects, connId, 'stroke_rate', 'Drawing updates are arriving too quickly.')
    return false
  }
  const points = command.type === 'beginStroke' ? [command.point] : command.points
  if (!points.every(finitePoint)) {
    error(effects, connId, 'invalid_points', 'Stroke coordinates must be finite normalized values.')
    return false
  }
  if ((state.turn?.pointCount ?? 0) + points.length > LIMITS.turnPoints) {
    error(effects, connId, 'drawing_full', 'This turn has reached its drawing point limit.')
    return false
  }
  return true
}

const relayStroke = (state: InternalGameState, stroke: Stroke, effects: DomainEffect[]) => {
  const drawer = currentDrawerSlot(state)
  if (!state.turn || drawer === null) return
  effects.push({
    type: 'broadcast',
    excludeSlot: drawer,
    message: { type: 'strokeRelay', turnId: state.turn.id, stroke: structuredClone(stroke) }
  })
}

const handleStroke = (
  state: InternalGameState,
  connId: string,
  command: Extract<ClientCommand, { type: 'beginStroke' | 'appendStroke' | 'endStroke' }>,
  env: EventEnvironment,
  effects: DomainEffect[]
) => {
  if (!validateStrokeAction(state, connId, command, env, effects) || !state.turn) return
  if (command.type === 'beginStroke') {
    if (state.turn.drawing.some((stroke) => stroke.id === command.strokeId)) {
      error(effects, connId, 'stroke_exists', 'That stroke ID is already in use.')
      return
    }
    const stroke: Stroke = {
      id: command.strokeId,
      color: command.style.color,
      width: command.style.width,
      points: [command.point],
      complete: false
    }
    state.turn.drawing.push(stroke)
    state.turn.pointCount += 1
    relayStroke(state, stroke, effects)
    return
  }
  const stroke = state.turn.drawing.find((item) => item.id === command.strokeId)
  if (!stroke || stroke.complete) {
    error(effects, connId, 'stroke_missing', 'That stroke is missing or already complete.')
    return
  }
  stroke.points.push(...command.points)
  state.turn.pointCount += command.points.length
  if (command.type === 'endStroke') stroke.complete = true
  relayStroke(state, stroke, effects)
}

const resumeSlot = (
  state: InternalGameState,
  slot: InternalSlot,
  connId: string,
  env: EventEnvironment,
  effects: DomainEffect[],
  rotateToken: boolean
) => {
  if (slot.connId && slot.connId !== connId) effects.push({ type: 'unbindConnection', connId: slot.connId })
  slot.connId = connId
  slot.present = true
  slot.disconnectedAt = null
  slot.claimableAt = null
  if (rotateToken) slot.token = env.newToken
  removeSpectator(state, connId)
  effects.push({ type: 'cancelDeadline', key: slotDeadlineKey(slot.index) })
  effects.push({
    type: 'sendConnection',
    connId,
    message: { type: 'welcome', actor: 'slot', slot: slot.index, token: slot.token }
  })
  if (state.phase === 'SUSPENDED' && currentDrawerSlot(state) === slot.index && state.suspension) {
    const suspension = state.suspension
    state.suspension = null
    effects.push(...enterPhase(state, suspension.priorPhase, env.now, suspension.remainingMs))
  }
}

const handleJoin = (
  state: InternalGameState,
  connId: string,
  command: Extract<ClientCommand, { type: 'join' }>,
  env: EventEnvironment,
  effects: DomainEffect[]
) => {
  const existingActor = findSlotByConnection(state, connId)
  if (existingActor) {
    effects.push({ type: 'sendConnection', connId, message: { type: 'welcome', actor: 'slot', slot: existingActor.index, token: existingActor.token } })
    return
  }
  if (command.token) {
    const slot = state.slots.find((candidate) => candidate.token === command.token)
    if (slot && !slot.present) {
      resumeSlot(state, slot, connId, env, effects, false)
      return
    }
  }
  if (state.phase === 'LOBBY' && state.slots.length < LIMITS.maxPlayers) {
    const index = state.slots.length
    const slot: InternalSlot = {
      index,
      name: command.name.trim(),
      connId,
      present: true,
      token: env.newToken,
      isHost: state.hostSlot === null,
      disconnectedAt: null,
      claimableAt: null
    }
    state.slots.push(slot)
    state.scores[scoreKey(index)] = 0
    removeSpectator(state, connId)
    if (state.hostSlot === null) state.hostSlot = index
    effects.push({ type: 'sendConnection', connId, message: { type: 'welcome', actor: 'slot', slot: index, token: slot.token } })
    return
  }
  ensureSpectator(state, connId)
  effects.push({ type: 'sendConnection', connId, message: { type: 'welcome', actor: 'spectator', slot: null } })
}

const handleClaim = (
  state: InternalGameState,
  connId: string,
  command: Extract<ClientCommand, { type: 'claimSlot' }>,
  env: EventEnvironment,
  effects: DomainEffect[]
) => {
  if (findSlotByConnection(state, connId)) {
    error(effects, connId, 'already_player', 'This connection already controls a player slot.')
    return
  }
  const slot = state.slots[command.slot]
  if (!slot || slot.present) {
    error(effects, connId, 'slot_unavailable', 'That slot is not available.')
    return
  }
  const validToken = command.token !== undefined && command.token === slot.token
  const publiclyClaimable = slot.claimableAt !== null && slot.claimableAt <= env.now
  if (!validToken && !publiclyClaimable) {
    error(effects, connId, 'slot_reserved', 'That slot is still reserved for reconnect.')
    return
  }
  resumeSlot(state, slot, connId, env, effects, !validToken)
}

const handleStart = (state: InternalGameState, connId: string, env: EventEnvironment, effects: DomainEffect[]) => {
  const actor = findSlotByConnection(state, connId)
  if (!actor?.isHost || state.phase !== 'LOBBY') {
    error(effects, connId, 'host_lobby_only', 'Only the lobby host can start the game.')
    return
  }
  const participants = state.slots.filter((slot) => slot.present).map((slot) => slot.index)
  if (participants.length < 2 || !isGameSettings(state.settings)) {
    error(effects, connId, 'invalid_start', 'At least two present players and valid settings are required.')
    return
  }
  state.participantSlots = participants
  state.firstDrawerPosition = Math.abs(env.randomIndex) % participants.length
  state.currentDrawerPosition = state.firstDrawerPosition
  state.round = 1
  state.turnsThisRound = 0
  state.usedWords = []
  state.scores = Object.fromEntries(state.slots.map((slot) => [scoreKey(slot.index), 0]))
  state.roundScores = Object.fromEntries(state.slots.map((slot) => [scoreKey(slot.index), 0]))
  startTurn(state, env, effects)
}

const handleGuess = (
  state: InternalGameState,
  connId: string,
  command: Extract<ClientCommand, { type: 'submitGuess' }>,
  env: EventEnvironment,
  effects: DomainEffect[]
) => {
  if (!validTurnCommand(state, command, connId, effects) || state.phase !== 'GUESS' || !state.turn?.word) {
    if (state.phase !== 'GUESS') error(effects, connId, 'guessing_closed', 'Guesses are not accepted in this phase.')
    return
  }
  const actor = findSlotByConnection(state, connId)
  if (!actor || !eligibleGuessers(state).includes(actor.index)) {
    error(effects, connId, 'not_eligible', 'This slot is not eligible to guess.')
    return
  }
  if (state.turn.guesses[scoreKey(actor.index)]) {
    error(effects, connId, 'already_guessed', 'Only one guess is allowed per cycle.')
    return
  }
  const automatic = isExactCanonicalGuess(command.text, state.turn.word)
  const guess: InternalGuess = {
    slot: actor.index,
    text: command.text.trim(),
    rating: null,
    correct: automatic,
    automatic
  }
  state.turn.guesses[scoreKey(actor.index)] = guess
  if (automatic) awardCorrect(state, actor.index)
  effects.push({ type: 'broadcast', message: { type: 'guessSubmitted', cycle: state.turn.guessCycle, slot: actor.index } })
  if (everyEligibleSubmitted(state)) finishGuessPhase(state, env, effects)
}

const handleRating = (
  state: InternalGameState,
  connId: string,
  command: Extract<ClientCommand, { type: 'rateGuess' | 'confirmCorrect' }>,
  env: EventEnvironment,
  effects: DomainEffect[]
) => {
  if (!validTurnCommand(state, command, connId, effects) || state.phase !== 'RATE') {
    if (state.phase !== 'RATE') error(effects, connId, 'rating_closed', 'Ratings are not accepted in this phase.')
    return
  }
  if (!validDrawer(state, connId, effects) || !state.turn) return
  const guess = state.turn.guesses[scoreKey(command.slot)]
  if (!guess || guess.correct || guess.rating !== null) {
    error(effects, connId, 'guess_resolved', 'That guess is missing or already resolved.')
    return
  }
  if (command.type === 'rateGuess') guess.rating = command.rating
  else {
    guess.correct = true
    awardCorrect(state, guess.slot)
  }
  completeRatingIfReady(state, env, effects)
}

const handleCommand = (state: InternalGameState, event: Extract<DomainEvent, { type: 'command' }>, effects: DomainEffect[]) => {
  const { connId, command } = event
  if (command.type === 'join') return handleJoin(state, connId, command, event, effects)
  if (command.type === 'claimSlot') return handleClaim(state, connId, command, event, effects)
  if (command.type === 'resync') return

  const actor = findSlotByConnection(state, connId)
  if (!actor) {
    error(effects, connId, 'player_only', 'Spectators cannot perform that action.')
    return
  }

  switch (command.type) {
    case 'setName':
      if (state.phase !== 'LOBBY') error(effects, connId, 'lobby_only', 'Names can only be changed in the lobby.')
      else actor.name = command.name.trim()
      break
    case 'setSettings':
      if (!actor.isHost || state.phase !== 'LOBBY') error(effects, connId, 'host_lobby_only', 'Only the lobby host can change settings.')
      else state.settings = { ...command.settings }
      break
    case 'start':
      handleStart(state, connId, event, effects)
      break
    case 'chooseWord':
      if (!validTurnCommand(state, command, connId, effects) || state.phase !== 'CHOOSE' || !validDrawer(state, connId, effects)) {
        if (state.phase !== 'CHOOSE') error(effects, connId, 'choice_closed', 'Word choice is not available now.')
      } else chooseWord(state, command.optionIndex, event, effects)
      break
    case 'beginStroke':
    case 'appendStroke':
    case 'endStroke':
      handleStroke(state, connId, command, event, effects)
      break
    case 'submitGuess':
      handleGuess(state, connId, command, event, effects)
      break
    case 'rateGuess':
    case 'confirmCorrect':
      handleRating(state, connId, command, event, effects)
      break
    case 'submitHint':
      if (!validTurnCommand(state, command, connId, effects) || state.phase !== 'HINT' || state.settings.hintMode !== 'typedSteer' || !validDrawer(state, connId, effects) || !state.turn?.word) {
        error(effects, connId, 'hint_closed', 'A typed hint is not available now.')
      } else if (containsCanonicalWord(command.text, state.turn.word)) {
        error(effects, connId, 'hint_leaks_word', 'The hint cannot contain the answer.')
      } else {
        state.turn.typedHint = command.text.trim()
        effects.push({ type: 'broadcast', message: { type: 'typedHint', cycle: state.turn.guessCycle, text: state.turn.typedHint } })
        enterGuess(state, event, effects)
      }
      break
    case 'leave': {
      const leavingDrawer = actor.index === currentDrawerSlot(state) && !['LOBBY', 'GAME_END'].includes(state.phase)
      actor.present = false
      actor.connId = null
      actor.disconnectedAt = event.now
      actor.claimableAt = event.now
      actor.token = event.newToken
      effects.push({ type: 'unbindConnection', connId })
      if (actor.isHost) assignHost(state, actor.index, effects)
      if (leavingDrawer) advanceTurn(state, event, effects)
      break
    }
    case 'forceStop':
      if (!actor.isHost || state.phase === 'LOBBY' || presentParticipants(state).length !== 1) {
        error(effects, connId, 'cannot_force_stop', 'Only the sole present host can stop an active game.')
      } else resetToLobby(state, event, effects)
      break
    case 'playAgain':
      if (!actor.isHost || state.phase !== 'GAME_END') error(effects, connId, 'results_host_only', 'Only the host can return results to the lobby.')
      else resetToLobby(state, event, effects)
      break
    case 'nextRound':
      if (!actor.isHost || state.phase !== 'ROUND_END') {
        error(effects, connId, 'round_host_only', 'Only the host can start the next round.')
      } else {
        state.round += 1
        state.roundScores = Object.fromEntries(state.slots.map((slot) => [scoreKey(slot.index), 0]))
        advanceToNextPresentDrawer(state, event, effects)
      }
      break
  }
}

const handleDisconnect = (state: InternalGameState, event: Extract<DomainEvent, { type: 'disconnect' }>, effects: DomainEffect[]) => {
  const slot = findSlotByConnection(state, event.connId)
  if (!slot) {
    removeSpectator(state, event.connId)
    return
  }
  slot.present = false
  slot.connId = null
  slot.disconnectedAt = event.now
  slot.claimableAt = event.now + LIMITS.reconnectGraceMs
  effects.push({
    type: 'scheduleDeadline',
    deadline: {
      key: slotDeadlineKey(slot.index),
      kind: 'slotGrace',
      slot: slot.index,
      at: slot.claimableAt,
      turnId: state.turn?.id ?? 0,
      phaseRevision: state.phaseRevision
    }
  })
  effects.push({ type: 'broadcast', message: { type: 'slotMissing', slot: slot.index, claimableAt: slot.claimableAt } })
  if (slot.isHost) assignHost(state, slot.index, effects)
  const drawerOperated = ['CHOOSE', 'DRAW', 'RATE', 'HINT'].includes(state.phase)
  if (slot.index === currentDrawerSlot(state) && drawerOperated) suspendDrawerPhase(state, event, effects)
  else if (state.phase === 'GUESS' && everyEligibleSubmitted(state)) finishGuessPhase(state, event, effects)
}

const handleDeadline = (state: InternalGameState, event: Extract<DomainEvent, { type: 'deadline' }>, effects: DomainEffect[]) => {
  const { deadline } = event
  if (deadline.kind === 'slotGrace') {
    const slot = deadline.slot === undefined ? undefined : state.slots[deadline.slot]
    if (slot && !slot.present && slot.claimableAt !== null && slot.claimableAt <= event.now) return
    return
  }
  if (deadline.key !== phaseDeadlineKey() || deadline.turnId !== (state.turn?.id ?? 0) || deadline.phaseRevision !== state.phaseRevision) return
  switch (state.phase) {
    case 'CHOOSE':
      chooseWord(state, Math.abs(event.randomIndex) % 3, event, effects)
      break
    case 'DRAW':
      enterGuess(state, event, effects)
      break
    case 'GUESS':
      finishGuessPhase(state, event, effects)
      break
    case 'RATE':
      if (state.turn) {
        for (const guess of Object.values(state.turn.guesses)) if (!guess.correct && guess.rating === null) guess.rating = 'cold'
      }
      enterPartialReveal(state, event, effects)
      break
    case 'PARTIAL_REVEAL':
      if (everyPresentGuesserCorrect(state) || (state.turn?.guessCycle ?? 0) >= state.settings.guessRounds) enterTurnReveal(state, event, effects)
      else enterHintOrNextGuess(state, event, effects)
      break
    case 'HINT':
      enterGuess(state, event, effects)
      break
    case 'TURN_REVEAL':
      advanceTurn(state, event, effects)
      break
    case 'SUSPENDED':
      advanceTurn(state, event, effects)
      break
    default:
      break
  }
}

export const reduce = (input: InternalGameState, event: DomainEvent): Reduction => {
  const state = clone(input)
  const effects: DomainEffect[] = []
  switch (event.type) {
    case 'connect':
      ensureSpectator(state, event.connId)
      break
    case 'disconnect':
      handleDisconnect(state, event, effects)
      break
    case 'command':
      handleCommand(state, event, effects)
      break
    case 'deadline':
      handleDeadline(state, event, effects)
      break
  }
  effects.push({ type: 'syncAll' })
  return { state, effects }
}
