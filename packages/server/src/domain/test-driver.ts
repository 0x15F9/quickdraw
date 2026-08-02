import type { ClientCommand } from '@quickdraw/shared'
import { createInitialState } from './state'
import { reduce } from './reducer'
import type { DomainDeadline, DomainEffect, DomainEvent, InternalGameState } from './types'

type BareDomainEvent = DomainEvent extends infer Event
  ? Event extends DomainEvent
    ? Omit<Event, 'now' | 'newToken' | 'randomIndex' | 'wordOptions'>
    : never
  : never

export class DomainDriver {
  state: InternalGameState = createInitialState()
  now = 1_700_000_000_000
  tokenCounter = 0
  randomIndex = 0
  wordOptions: [string, string, string] = ['cat', 'rocket', 'piano']
  lastEffects: DomainEffect[] = []

  environment() {
    return {
      now: this.now,
      newToken: `token-${String(++this.tokenCounter).padStart(16, '0')}`,
      randomIndex: this.randomIndex,
      wordOptions: this.wordOptions
    }
  }

  dispatch(event: BareDomainEvent) {
    const reduction = reduce(this.state, { ...event, ...this.environment() } as DomainEvent)
    this.state = reduction.state
    this.lastEffects = reduction.effects
    return reduction
  }

  connect(connId: string) {
    return this.dispatch({ type: 'connect', connId })
  }

  command(connId: string, command: ClientCommand) {
    return this.dispatch({ type: 'command', connId, command })
  }

  join(connId: string, name: string, token?: string) {
    this.connect(connId)
    return this.command(connId, token ? { type: 'join', name, token } : { type: 'join', name })
  }

  disconnect(connId: string) {
    return this.dispatch({ type: 'disconnect', connId })
  }

  phaseDeadline(deadline?: DomainDeadline) {
    const current: DomainDeadline = deadline ?? {
      key: 'phase',
      kind: 'phase',
      at: this.state.phaseEndsAt ?? this.now,
      turnId: this.state.turn?.id ?? 0,
      phaseRevision: this.state.phaseRevision
    }
    this.now = Math.max(this.now, current.at)
    return this.dispatch({ type: 'deadline', deadline: current })
  }

  startTwoPlayers() {
    this.join('a', 'Ada')
    this.join('b', 'Ben')
    this.command('a', { type: 'start' })
    return this
  }

  choose(optionIndex = 0) {
    const drawer = this.state.currentDrawerPosition === 0 ? 'a' : 'b'
    this.command(drawer, { type: 'chooseWord', turnId: this.state.turn!.id, optionIndex })
    return this
  }
}
