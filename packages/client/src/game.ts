import {
  DEFAULT_SETTINGS,
  isServerMessage,
  type ClientCommand,
  type DrawerGuess,
  type GameSettings,
  type PublicSnapshot,
  type ServerMessage,
  type Stroke,
  type TurnRevealMessage
} from '@quickdraw/shared'
import { computed, reactive, readonly } from 'vue'

type ConnectionState = 'connecting' | 'open' | 'closed'

interface DrawerView {
  turnId: number
  word: string | null
  options: string[]
  guesses: DrawerGuess[]
}

const storage = {
  get(key: string) {
    try { return localStorage.getItem(key) } catch { return null }
  },
  set(key: string, value: string) {
    try { localStorage.setItem(key, value) } catch { /* private contexts can deny storage */ }
  },
  remove(key: string) {
    try { localStorage.removeItem(key) } catch { /* ignore */ }
  }
}

const state = reactive({
  connection: 'closed' as ConnectionState,
  actor: 'spectator' as 'slot' | 'spectator',
  slot: null as number | null,
  snapshot: null as PublicSnapshot | null,
  drawer: null as DrawerView | null,
  lastReveal: null as TurnRevealMessage | null,
  error: null as string | null,
  name: storage.get('quickdraw:name') ?? `Player ${Math.floor(Math.random() * 90 + 10)}`,
  settingsDraft: { ...DEFAULT_SETTINGS } as GameSettings
})

let socket: WebSocket | null = null
let reconnectTimer: ReturnType<typeof setTimeout> | null = null
let intentionallyClosed = false

const socketUrl = () => {
  const url = new URL('/game', window.location.href)
  url.protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  return url.href
}

const applyStroke = (stroke: Stroke) => {
  if (!state.snapshot) return
  const index = state.snapshot.drawing.findIndex((item) => item.id === stroke.id)
  if (index === -1) state.snapshot.drawing.push(structuredClone(stroke))
  else state.snapshot.drawing[index] = structuredClone(stroke)
}

const handleMessage = (message: ServerMessage) => {
  switch (message.type) {
    case 'welcome':
      state.actor = message.actor === 'slot' ? 'slot' : 'spectator'
      state.slot = message.slot
      if (message.token) storage.set('quickdraw:token', message.token)
      if (message.actor === 'spectator') state.drawer = null
      break
    case 'snapshot':
      state.snapshot = message.snapshot
      state.settingsDraft = { ...message.snapshot.settings }
      if (state.slot === null || state.slot !== message.snapshot.drawerSlot) state.drawer = null
      if (message.snapshot.phase !== 'TURN_REVEAL') state.lastReveal = null
      break
    case 'drawerState':
      if (state.slot !== null && state.snapshot?.drawerSlot === state.slot) {
        state.drawer = { ...message, options: [...message.options], guesses: message.guesses.map((guess) => ({ ...guess })) }
      }
      break
    case 'wordOptions':
      if (state.slot !== null && state.snapshot?.drawerSlot === state.slot) {
        state.drawer = { turnId: message.turnId, word: null, options: [...message.options], guesses: [] }
      }
      break
    case 'strokeRelay':
      applyStroke(message.stroke)
      break
    case 'turnReveal':
      state.lastReveal = message
      break
    case 'error':
      state.error = message.message
      if (message.code === 'slot_unavailable' || message.code === 'slot_reserved') send({ type: 'resync' })
      break
    default:
      break
  }
}

const scheduleReconnect = () => {
  if (intentionallyClosed || reconnectTimer) return
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null
    connect()
  }, 1000)
}

export const connect = () => {
  if (socket?.readyState === WebSocket.OPEN || socket?.readyState === WebSocket.CONNECTING) return
  intentionallyClosed = false
  state.connection = 'connecting'
  socket = new WebSocket(socketUrl())
  socket.addEventListener('open', () => {
    state.connection = 'open'
    const token = storage.get('quickdraw:token')
    send(token ? { type: 'join', name: state.name, token } : { type: 'join', name: state.name })
    send({ type: 'resync' })
  })
  socket.addEventListener('message', (event) => {
    try {
      const parsed: unknown = JSON.parse(String(event.data))
      if (isServerMessage(parsed)) handleMessage(parsed)
      else state.error = 'The server sent an unsupported message.'
    } catch {
      state.error = 'The server sent unreadable data.'
    }
  })
  socket.addEventListener('close', () => {
    state.connection = 'closed'
    socket = null
    scheduleReconnect()
  })
  socket.addEventListener('error', () => {
    state.error = 'The game server is unavailable. Reconnecting…'
  })
}

export const disconnect = () => {
  intentionallyClosed = true
  if (reconnectTimer) clearTimeout(reconnectTimer)
  reconnectTimer = null
  socket?.close()
  socket = null
  state.connection = 'closed'
}

export const send = (command: ClientCommand) => {
  if (socket?.readyState !== WebSocket.OPEN) {
    state.error = 'Still reconnecting to the game.'
    return false
  }
  socket.send(JSON.stringify(command))
  return true
}

export const updateName = (name: string) => {
  const trimmed = name.trim()
  if (!trimmed) return
  state.name = trimmed
  storage.set('quickdraw:name', trimmed)
  send({ type: 'setName', name: trimmed })
}

export const forgetToken = () => storage.remove('quickdraw:token')

export const useGame = () => ({
  state: readonly(state),
  mutable: state,
  isHost: computed(() => state.slot !== null && state.snapshot?.hostSlot === state.slot),
  isDrawer: computed(() => state.slot !== null && state.snapshot?.drawerSlot === state.slot),
  isSpectator: computed(() => state.actor === 'spectator'),
  send,
  connect,
  disconnect,
  updateName,
  forgetToken
})
