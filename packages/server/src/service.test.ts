import { describe, expect, test } from 'bun:test'
import { createApp } from './app'
import type { GameSocket } from './connections'
import { GameService } from './service'

class MemorySocket implements GameSocket {
  messages: unknown[] = []
  status = 1
  closed = false
  send(payload: string) {
    this.messages.push(JSON.parse(payload))
    return this.status
  }
  close() { this.closed = true }
}

const serviceFixture = () => {
  let token = 0
  return new GameService({
    now: () => 1_700_000_000_000,
    token: () => `token-${String(++token).padStart(16, '0')}`,
    randomIndex: () => 0,
    schedulerClock: { now: () => 1_700_000_000_000, set: () => 1 as unknown as ReturnType<typeof setTimeout>, clear: () => {} }
  })
}

describe('game service integration', () => {
  test('binds actors and routes private choices only to the drawer', () => {
    const service = serviceFixture()
    const a = new MemorySocket()
    const b = new MemorySocket()
    const spectator = new MemorySocket()
    service.connect('a', a)
    service.receive('a', { type: 'join', name: 'Ada' })
    service.connect('b', b)
    service.receive('b', { type: 'join', name: 'Ben' })
    service.receive('a', { type: 'start' })
    service.connect('s', spectator)
    service.receive('s', { type: 'join', name: 'Sid' })

    expect(service.connections.actor('a')).toEqual({ kind: 'slot', slot: 0 })
    expect(service.connections.actor('s')).toEqual({ kind: 'spectator' })
    expect(a.messages.some((message: any) => message.type === 'wordOptions')).toBe(true)
    expect(b.messages.some((message: any) => message.type === 'wordOptions')).toBe(false)
    expect(spectator.messages.some((message: any) => message.type === 'snapshot')).toBe(true)
    const privateOptions = (a.messages.find((message: any) => message.type === 'wordOptions') as any).options
    expect(JSON.stringify(b.messages)).not.toContain(privateOptions[0])
    service.stop()
  })

  test('isolates a dropped recipient while delivering to others', () => {
    const service = serviceFixture()
    const dropped = new MemorySocket()
    const healthy = new MemorySocket()
    service.connect('bad', dropped)
    service.connect('good', healthy)
    dropped.status = 0
    service.receive('good', { type: 'join', name: 'Good' })
    expect(service.connections.get('bad')).toBeNull()
    expect(healthy.messages.length).toBeGreaterThan(0)
    service.stop()
  })

  test('exposes a health response through the Elysia app', async () => {
    const service = serviceFixture()
    const response = await createApp(service).handle(new Request('http://localhost/health'))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true, phase: 'LOBBY' })
    service.stop()
  })
})
