import type { ClientCommand } from '@quickdraw/shared'
import {
  createInitialState,
  currentDrawerSlot,
  findSlotByConnection,
  projectDrawerState,
  projectPublicSnapshot,
  reduce,
  type DomainDeadline,
  type DomainEffect,
  type DomainEvent,
  type EventEnvironment,
  type InternalGameState
} from './domain'
import { ConnectionRegistry, type GameSocket } from './connections'
import { DeadlineScheduler, type SchedulerClock } from './scheduler'
import { sampleWordOptions } from './word-bank'

export interface ServiceDependencies {
  now?: () => number
  token?: () => string
  randomIndex?: (maximum: number) => number
  schedulerClock?: SchedulerClock
}

const secureToken = () => `${crypto.randomUUID()}${crypto.randomUUID()}`.replaceAll('-', '')
const randomIndex = (maximum: number) => {
  if (maximum <= 1) return 0
  const data = new Uint32Array(1)
  crypto.getRandomValues(data)
  return (data[0] ?? 0) % maximum
}

export class GameService {
  state: InternalGameState
  readonly connections = new ConnectionRegistry()
  readonly scheduler: DeadlineScheduler
  readonly #now: () => number
  readonly #token: () => string
  readonly #randomIndex: (maximum: number) => number

  constructor(dependencies: ServiceDependencies = {}) {
    this.state = createInitialState()
    this.#now = dependencies.now ?? Date.now
    this.#token = dependencies.token ?? secureToken
    this.#randomIndex = dependencies.randomIndex ?? randomIndex
    this.scheduler = new DeadlineScheduler((deadline) => this.deadline(deadline), dependencies.schedulerClock)
  }

  connect(id: string, socket: GameSocket) {
    this.connections.add(id, socket)
    this.dispatch({ type: 'connect', connId: id, ...this.environment() })
  }

  disconnect(id: string) {
    this.dispatch({ type: 'disconnect', connId: id, ...this.environment() })
    this.connections.remove(id)
  }

  receive(id: string, command: ClientCommand) {
    this.dispatch({ type: 'command', connId: id, command, ...this.environment() })
  }

  deadline(deadline: DomainDeadline) {
    this.dispatch({ type: 'deadline', deadline, ...this.environment() })
  }

  stop() {
    this.scheduler.clear()
    for (const { id } of this.connections.entries()) this.connections.close(id, 1001, 'Server shutting down')
  }

  environment(): EventEnvironment {
    return {
      now: this.#now(),
      newToken: this.#token(),
      randomIndex: this.#randomIndex(Number.MAX_SAFE_INTEGER),
      wordOptions: sampleWordOptions(this.state.usedWords, this.#randomIndex)
    }
  }

  dispatch(event: DomainEvent) {
    const reduction = reduce(this.state, event)
    this.state = reduction.state
    this.syncBindings()
    for (const effect of reduction.effects) this.applyEffect(effect, event.now)
  }

  syncBindings() {
    for (const connection of this.connections.entries()) {
      const slot = findSlotByConnection(this.state, connection.id)
      if (slot) this.connections.bind(connection.id, { kind: 'slot', slot: slot.index })
      else if (this.state.spectators.includes(connection.id)) this.connections.bind(connection.id, { kind: 'spectator' })
      else this.connections.bind(connection.id, { kind: 'unbound' })
    }
  }

  applyEffect(effect: DomainEffect, now: number) {
    switch (effect.type) {
      case 'scheduleDeadline':
        this.scheduler.schedule(effect.deadline)
        break
      case 'cancelDeadline':
        this.scheduler.cancel(effect.key)
        break
      case 'sendConnection':
        this.connections.send(effect.connId, effect.message)
        break
      case 'sendDrawer': {
        const connId = this.state.slots[effect.slot]?.connId
        if (connId) this.connections.send(connId, effect.message)
        break
      }
      case 'broadcast':
        for (const connection of this.connections.entries()) {
          if (effect.excludeSlot !== undefined && connection.actor.kind === 'slot' && connection.actor.slot === effect.excludeSlot) continue
          this.connections.send(connection.id, effect.message)
        }
        break
      case 'reveal':
        for (const connection of this.connections.entries()) this.connections.send(connection.id, effect.message)
        break
      case 'syncAll':
        this.syncAll(now)
        break
      case 'unbindConnection':
        this.connections.close(effect.connId)
        break
    }
  }

  syncAll(now = this.#now()) {
    const snapshot = projectPublicSnapshot(this.state, now)
    const drawerSlot = currentDrawerSlot(this.state)
    const drawerState = projectDrawerState(this.state)
    for (const connection of this.connections.entries()) {
      this.connections.send(connection.id, { type: 'snapshot', snapshot })
      if (drawerState && connection.actor.kind === 'slot' && connection.actor.slot === drawerSlot) {
        this.connections.send(connection.id, drawerState)
      }
    }
  }
}
