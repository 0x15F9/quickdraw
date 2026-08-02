import { vi } from 'vitest'

class TestResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

class TestWebSocket extends EventTarget {
  static readonly CONNECTING = 0
  static readonly OPEN = 1
  static readonly CLOSING = 2
  static readonly CLOSED = 3
  readonly CONNECTING = 0
  readonly OPEN = 1
  readonly CLOSING = 2
  readonly CLOSED = 3
  readyState = TestWebSocket.CONNECTING
  send = vi.fn()
  close = vi.fn()
  constructor(public readonly url: string) { super() }
}

const audioStart = vi.fn()
class TestAudioContext {
  state: AudioContextState = 'running'
  currentTime = 0
  destination = {}
  resume = vi.fn(async () => { this.state = 'running' })
  close = vi.fn(async () => { this.state = 'closed' })
  createOscillator = () => ({
    type: 'sine',
    frequency: { setValueAtTime: vi.fn() },
    connect: vi.fn(),
    start: audioStart,
    stop: vi.fn()
  })
  createGain = () => ({
    gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
    connect: vi.fn()
  })
}

Object.assign(globalThis, {
  ResizeObserver: TestResizeObserver,
  WebSocket: TestWebSocket,
  AudioContext: TestAudioContext,
  __quickdrawAudioStart: audioStart
})

Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
  value: () => ({
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    set strokeStyle(_: string) {},
    set lineWidth(_: number) {},
    set lineCap(_: string) {},
    set lineJoin(_: string) {},
    set fillStyle(_: string) {}
  })
})
Object.defineProperty(HTMLCanvasElement.prototype, 'getBoundingClientRect', {
  value: () => ({ x: 0, y: 0, left: 0, top: 0, right: 400, bottom: 300, width: 400, height: 300, toJSON: () => ({}) })
})
Object.defineProperty(HTMLCanvasElement.prototype, 'setPointerCapture', { value: vi.fn() })
