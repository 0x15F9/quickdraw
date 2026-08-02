export interface GameSocket {
  send(payload: string): number
  close?(code?: number, reason?: string): void
}

export type BoundActor = { kind: 'slot'; slot: number } | { kind: 'spectator' } | { kind: 'unbound' }

interface ConnectionRecord {
  socket: GameSocket
  actor: BoundActor
}

export class ConnectionRegistry {
  readonly #connections = new Map<string, ConnectionRecord>()

  add(id: string, socket: GameSocket) {
    this.#connections.set(id, { socket, actor: { kind: 'unbound' } })
  }

  remove(id: string) {
    this.#connections.delete(id)
  }

  close(id: string, code = 1000, reason = 'Connection replaced') {
    const record = this.#connections.get(id)
    record?.socket.close?.(code, reason)
    this.#connections.delete(id)
  }

  bind(id: string, actor: BoundActor) {
    const record = this.#connections.get(id)
    if (record) record.actor = actor
  }

  actor(id: string) {
    return this.#connections.get(id)?.actor ?? null
  }

  get(id: string) {
    return this.#connections.get(id)?.socket ?? null
  }

  entries() {
    return [...this.#connections.entries()].map(([id, record]) => ({ id, ...record }))
  }

  send(id: string, payload: unknown) {
    const socket = this.get(id)
    if (!socket) return 0
    try {
      const status = socket.send(JSON.stringify(payload))
      if (status === 0) this.remove(id)
      return status
    } catch {
      this.remove(id)
      return 0
    }
  }
}
