import { enableAutoUnmount, mount } from '@vue/test-utils'
import ui from '@nuxt/ui/vue-plugin'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { PublicSnapshot } from '@quickdraw/shared'
import App from './App.vue'
import DrawingCanvas from './components/DrawingCanvas.vue'
import { useGame } from './game'

const game = useGame()
enableAutoUnmount(afterEach)
const baseSnapshot = (): PublicSnapshot => ({
  phase: 'GUESS',
  settings: { rounds: 1, chooseSec: 2, drawSec: 3, guessSec: 5, guessRounds: 2, hintMode: 'none' },
  slots: [
    { index: 0, name: 'Ada', present: true, isHost: true, claimable: false, score: 1, roundScore: 1 },
    { index: 1, name: 'Ben', present: true, isHost: false, claimable: false, score: 0, roundScore: 0 }
  ],
  spectatorCount: 0,
  hostSlot: 0,
  participantSlots: [0, 1],
  drawerSlot: 0,
  round: 1,
  turnsThisRound: 0,
  turnId: 1,
  phaseRevision: 3,
  phaseEndsAt: Date.now() + 3_000,
  guessCycle: 1,
  submittedSlots: [],
  correctSlots: [],
  drawing: [{ id: 's', color: '#112233', width: 0.01, points: [{ x: 0.1, y: 0.2 }, { x: 0.3, y: 0.4 }], complete: true }],
  partialReveal: [],
  typedHint: null,
  revealedWord: null,
  suspendedPhase: null
})

beforeEach(() => {
  ;(globalThis as any).__quickdrawAudioStart.mockClear()
  game.mutable.actor = 'slot'
  game.mutable.slot = 1
  game.mutable.snapshot = baseSnapshot()
  game.mutable.drawer = { turnId: 1, word: 'cat', options: ['cat', 'rocket', 'piano'], guesses: [] }
  game.mutable.lastReveal = null
  game.mutable.error = null
})

afterEach(() => {
  game.disconnect()
})

const mountApp = () => mount(App, { global: { plugins: [ui] } })

describe('role-safe client rendering', () => {
  test('does not render drawer secrets for a guesser and shows the countdown', () => {
    const wrapper = mountApp()
    expect(wrapper.text()).not.toContain('cat')
    expect(wrapper.text()).not.toContain('rocket')
    expect(wrapper.text()).toContain('3s')
    expect(wrapper.get('[role="progressbar"]').attributes('aria-valuenow')).not.toBe('100')
    expect(wrapper.get('input[placeholder="What is it?"]')).toBeTruthy()
  })

  test('plays a two-note cue when the timer completes after audio is unlocked', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'))
    game.mutable.snapshot!.phaseEndsAt = Date.now() + 1_000
    const wrapper = mountApp()
    await wrapper.vm.$nextTick()
    window.dispatchEvent(new Event('pointerdown'))
    await vi.advanceTimersByTimeAsync(1_050)
    expect((globalThis as any).__quickdrawAudioStart).toHaveBeenCalledTimes(2)
    wrapper.unmount()
    vi.useRealTimers()
  })

  test('locks the guess form after submission', () => {
    game.mutable.snapshot!.submittedSlots = [1]
    const wrapper = mountApp()
    expect(wrapper.find('input[placeholder="What is it?"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('Guess locked')
  })

  test('renders drawer ratings and semantic confirmation controls', () => {
    game.mutable.slot = 0
    game.mutable.snapshot!.phase = 'RATE'
    game.mutable.drawer = { turnId: 1, word: 'cat', options: [], guesses: [{ slot: 1, text: 'kitten', rating: null, correct: false, automatic: false }] }
    const wrapper = mountApp()
    expect(wrapper.text()).toContain('kitten')
    expect(wrapper.text()).toContain('Correct')
  })

  test('renders partial reveal, public answer, suspension, and final results', async () => {
    game.mutable.snapshot!.phase = 'PARTIAL_REVEAL'
    game.mutable.snapshot!.partialReveal = [{ kind: 'rated', slot: 1, text: 'dog', rating: 'cold', redacted: false }]
    const wrapper = mountApp()
    expect(wrapper.text()).toContain('dog')
    game.mutable.snapshot!.phase = 'TURN_REVEAL'
    game.mutable.snapshot!.revealedWord = 'cat'
    await wrapper.vm.$nextTick()
    expect(wrapper.text()).toContain('cat')
    game.mutable.snapshot!.phase = 'SUSPENDED'
    await wrapper.vm.$nextTick()
    expect(wrapper.text()).toContain('Drawer disconnected')
    game.mutable.snapshot!.phase = 'GAME_END'
    await wrapper.vm.$nextTick()
    expect(wrapper.text()).toContain('Final results')
  })

  test('shows round and total scores while waiting for the host', () => {
    game.mutable.slot = 0
    game.mutable.snapshot!.phase = 'ROUND_END'
    game.mutable.snapshot!.phaseEndsAt = null
    const wrapper = mountApp()
    expect(wrapper.text()).toContain('Round 1 complete')
    expect(wrapper.text()).toContain('This round')
    expect(wrapper.text()).toContain('Total')
    expect(wrapper.text()).toContain('Okay · start round 2')
    expect(wrapper.get('[role="progressbar"]').classes()).toContain('idle')
  })
})

describe('drawing canvas', () => {
  test('replays retained strokes and emits normalized begin commands', async () => {
    const snapshot = baseSnapshot()
    const wrapper = mount(DrawingCanvas, {
      props: { strokes: snapshot.drawing, active: true, turnId: 1, phaseRevision: 3 }
    })
    const event = new MouseEvent('pointerdown', { bubbles: true, clientX: 100, clientY: 75 })
    Object.defineProperty(event, 'pointerId', { value: 1 })
    wrapper.get('canvas').element.dispatchEvent(event)
    await wrapper.vm.$nextTick()
    const emitted = wrapper.emitted('command')
    expect(emitted?.[0]?.[0]).toMatchObject({ type: 'beginStroke', turnId: 1, phaseRevision: 3, point: { x: 0.25, y: 0.25 } })
  })

  test('creates strokes when randomUUID is unavailable on LAN HTTP', async () => {
    const originalRandomUuid = crypto.randomUUID
    Object.defineProperty(crypto, 'randomUUID', { configurable: true, value: undefined })
    const wrapper = mount(DrawingCanvas, {
      props: { strokes: [], active: true, turnId: 2, phaseRevision: 4 }
    })
    const event = new MouseEvent('pointerdown', { bubbles: true, cancelable: true, clientX: 200, clientY: 150 })
    Object.defineProperty(event, 'pointerId', { value: 7 })
    wrapper.get('canvas').element.dispatchEvent(event)
    await wrapper.vm.$nextTick()
    expect(wrapper.emitted('command')?.[0]?.[0]).toMatchObject({
      type: 'beginStroke',
      turnId: 2,
      strokeId: expect.stringMatching(/^stroke-/),
      point: { x: 0.5, y: 0.5 }
    })
    Object.defineProperty(crypto, 'randomUUID', { configurable: true, value: originalRandomUuid })
  })
})
