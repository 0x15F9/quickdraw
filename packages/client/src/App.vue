<script setup lang="ts">
import { FIXED_DURATIONS, LIMITS, type GameSettings, type Rating, type Stroke } from '@quickdraw/shared'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import DrawingCanvas from './components/DrawingCanvas.vue'
import { useGame } from './game'

const game = useGame()
const now = ref(Date.now())
const guess = ref('')
const hint = ref('')
const nameDraft = ref(game.state.name)
let ticker: ReturnType<typeof setInterval> | null = null
let beepTimer: ReturnType<typeof setTimeout> | null = null
let audioContext: AudioContext | null = null
let lastBeepDeadline: number | null = null

const snapshot = computed(() => game.state.snapshot)
const phase = computed(() => snapshot.value?.phase ?? 'LOBBY')
const remaining = computed(() => {
  const endsAt = snapshot.value?.phaseEndsAt
  return endsAt === null || endsAt === undefined ? null : Math.max(0, Math.ceil((endsAt - now.value) / 1000))
})
const phaseDurationMs = computed(() => {
  const view = snapshot.value
  if (!view?.phaseEndsAt) return null
  switch (view.phase) {
    case 'CHOOSE': return view.settings.chooseSec * 1000
    case 'DRAW': return view.settings.drawSec * 1000
    case 'GUESS': return view.settings.guessSec * 1000
    case 'RATE': return Math.max(1, view.submittedSlots.length) * FIXED_DURATIONS.ratePerGuessMs
    case 'PARTIAL_REVEAL': return FIXED_DURATIONS.partialRevealMs
    case 'HINT': return view.settings.hintMode === 'bonusDraw' ? FIXED_DURATIONS.bonusDrawMs : FIXED_DURATIONS.typedHintMs
    case 'TURN_REVEAL': return FIXED_DURATIONS.turnRevealMs
    case 'SUSPENDED': return LIMITS.reconnectGraceMs
    default: return null
  }
})
const remainingRatio = computed(() => {
  const endsAt = snapshot.value?.phaseEndsAt
  const duration = phaseDurationMs.value
  if (endsAt === null || endsAt === undefined || duration === null) return 1
  return Math.min(1, Math.max(0, (endsAt - now.value) / duration))
})
const remainingPercent = computed(() => Math.round(remainingRatio.value * 100))
const urgency = computed(() => remainingRatio.value <= 0.2 ? 'critical' : remainingRatio.value <= 0.45 ? 'warning' : 'steady')
const me = computed(() => game.state.slot === null ? null : snapshot.value?.slots.find((slot) => slot.index === game.state.slot) ?? null)
const eligibleToGuess = computed(() => {
  const view = snapshot.value
  const slot = game.state.slot
  return view?.phase === 'GUESS' && slot !== null && slot !== view.drawerSlot && !view.submittedSlots.includes(slot) && !view.correctSlots.includes(slot)
})
const activeCanvas = computed(() => game.isDrawer.value && (phase.value === 'DRAW' || (phase.value === 'HINT' && snapshot.value?.settings.hintMode === 'bonusDraw')))
const presentParticipants = computed(() => {
  const view = snapshot.value
  return view ? view.participantSlots.filter((slot) => view.slots.find((item) => item.index === slot)?.present).length : 0
})
const drawerName = computed(() => {
  const view = snapshot.value
  const drawerSlot = view?.drawerSlot
  return view && drawerSlot !== null && drawerSlot !== undefined ? view.slots.find((slot) => slot.index === drawerSlot)?.name ?? '—' : '—'
})
const canvasStrokes = computed<Stroke[]>(() => (snapshot.value?.drawing ?? []).map((stroke) => ({
  ...stroke,
  points: stroke.points.map((point) => ({ ...point }))
})) as Stroke[])

const submitGuess = () => {
  const view = snapshot.value
  if (!view || !guess.value.trim()) return
  game.send({ type: 'submitGuess', turnId: view.turnId, cycle: view.guessCycle, text: guess.value.trim() })
  guess.value = ''
}

const submitHint = () => {
  const view = snapshot.value
  if (!view || !hint.value.trim()) return
  game.send({ type: 'submitHint', turnId: view.turnId, cycle: view.guessCycle, text: hint.value.trim() })
  hint.value = ''
}

const choose = (optionIndex: number) => {
  const view = snapshot.value
  if (view) game.send({ type: 'chooseWord', turnId: view.turnId, optionIndex })
}

const rate = (slot: number, rating: Rating) => {
  const view = snapshot.value
  if (view) game.send({ type: 'rateGuess', turnId: view.turnId, cycle: view.guessCycle, slot, rating })
}

const confirm = (slot: number) => {
  const view = snapshot.value
  if (view) game.send({ type: 'confirmCorrect', turnId: view.turnId, cycle: view.guessCycle, slot })
}

const updateSettings = () => game.send({ type: 'setSettings', settings: { ...game.state.settingsDraft } as GameSettings })

const unlockAudio = async () => {
  if (audioContext) {
    if (audioContext.state === 'suspended') await audioContext.resume()
    return
  }
  const AudioContextConstructor = window.AudioContext ?? (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!AudioContextConstructor) return
  audioContext = new AudioContextConstructor()
  if (audioContext.state === 'suspended') await audioContext.resume()
}

const playTimerBeep = () => {
  const context = audioContext
  if (!context || context.state !== 'running') return
  for (const [offset, frequency] of [[0, 880], [0.14, 660]] as const) {
    const oscillator = context.createOscillator()
    const gain = context.createGain()
    const startsAt = context.currentTime + offset
    oscillator.type = 'sine'
    oscillator.frequency.setValueAtTime(frequency, startsAt)
    gain.gain.setValueAtTime(0.0001, startsAt)
    gain.gain.exponentialRampToValueAtTime(0.16, startsAt + 0.012)
    gain.gain.exponentialRampToValueAtTime(0.0001, startsAt + 0.1)
    oscillator.connect(gain)
    gain.connect(context.destination)
    oscillator.start(startsAt)
    oscillator.stop(startsAt + 0.11)
  }
}

const beepForDeadline = (deadline: number) => {
  if (lastBeepDeadline === deadline) return
  lastBeepDeadline = deadline
  playTimerBeep()
}

watch(() => snapshot.value?.phaseEndsAt ?? null, (deadline, previous) => {
  if (beepTimer) clearTimeout(beepTimer)
  beepTimer = null
  const currentTime = Date.now()
  if (previous != null && previous !== deadline && previous <= currentTime + 250 && previous >= currentTime - 1_000) {
    beepForDeadline(previous)
  }
  if (deadline !== null) {
    beepTimer = setTimeout(() => beepForDeadline(deadline), Math.max(0, deadline - currentTime))
  }
}, { immediate: true })

onMounted(() => {
  game.connect()
  ticker = setInterval(() => { now.value = Date.now() }, 250)
  window.addEventListener('pointerdown', unlockAudio, { once: true })
  window.addEventListener('keydown', unlockAudio, { once: true })
})
onBeforeUnmount(() => {
  if (ticker) clearInterval(ticker)
  if (beepTimer) clearTimeout(beepTimer)
  window.removeEventListener('pointerdown', unlockAudio)
  window.removeEventListener('keydown', unlockAudio)
  void audioContext?.close()
})
</script>

<template>
  <UApp>
    <div
      class="time-progress"
      :class="[urgency, { idle: phaseDurationMs === null }]"
      role="progressbar"
      aria-label="Time remaining in this phase"
      aria-valuemin="0"
      aria-valuemax="100"
      :aria-valuenow="phaseDurationMs === null ? 100 : remainingPercent"
    >
      <div class="time-progress-fill" :style="{ width: `${phaseDurationMs === null ? 100 : remainingPercent}%` }" />
      <span>{{ phaseDurationMs === null ? 'Waiting for the next timer' : `${remaining ?? 0} seconds remaining` }}</span>
    </div>
    <main class="app-shell">
      <header class="masthead">
        <div>
          <p class="eyebrow">One room · one ridiculous masterpiece</p>
          <h1>Quick<span>draw</span></h1>
        </div>
        <div class="connection" :class="game.state.connection">
          <i />{{ game.state.connection }}
        </div>
      </header>

      <p v-if="game.state.error" class="error-banner" @click="game.mutable.error = null">
        {{ game.state.error }} <span>Dismiss</span>
      </p>

      <section v-if="!snapshot" class="card centered">
        <div class="spinner" />
        <h2>Joining the table</h2>
        <p>The server is preparing your secret-safe view.</p>
      </section>

      <template v-else>
        <section class="status-strip">
          <div><small>Phase</small><strong>{{ phase.replaceAll('_', ' ') }}</strong></div>
          <div><small>Round</small><strong>{{ snapshot.round || '—' }} / {{ snapshot.settings.rounds }}</strong></div>
          <div><small>Drawer</small><strong>{{ drawerName }}</strong></div>
          <div><small>Timer</small><strong>{{ remaining === null ? '—' : `${remaining}s` }}</strong></div>
        </section>

        <section v-if="phase === 'LOBBY'" class="lobby-grid">
          <article class="card hero-card">
            <p class="eyebrow">Lobby</p>
            <h2>Gather the artists.</h2>
            <p>Up to eight players. Anyone else gets a front-row spectator seat.</p>
            <form class="name-row" @submit.prevent="game.updateName(nameDraft)">
              <input v-model="nameDraft" maxlength="24" aria-label="Your display name" />
              <button>Save name</button>
            </form>
            <div v-if="game.isSpectator.value" class="spectator-note">You are watching as a spectator. Claim a missing seat when one opens.</div>
          </article>

          <article class="card">
            <div class="section-heading"><h3>Players</h3><span>{{ snapshot.slots.filter(s => s.present).length }}/8</span></div>
            <ol class="roster">
              <li v-for="slot in snapshot.slots" :key="slot.index" :class="{ missing: !slot.present, me: slot.index === game.state.slot }">
                <span class="avatar">{{ slot.name.slice(0, 1).toUpperCase() }}</span>
                <span><strong>{{ slot.name }}</strong><small>{{ slot.isHost ? 'Host' : slot.present ? 'Ready' : 'Missing' }}</small></span>
                <button v-if="slot.claimable && game.isSpectator.value" class="tiny" @click="game.send({ type: 'claimSlot', slot: slot.index })">Claim</button>
                <b>{{ slot.score.toFixed(2) }}</b>
              </li>
            </ol>
          </article>

          <article class="card settings-card">
            <div class="section-heading"><h3>Game setup</h3><span>{{ game.isHost.value ? 'Host controls' : 'Host decides' }}</span></div>
            <label>Rounds <input v-model.number="game.mutable.settingsDraft.rounds" :disabled="!game.isHost.value" type="number" min="1" max="5" /></label>
            <label>Drawing seconds <input v-model.number="game.mutable.settingsDraft.drawSec" :disabled="!game.isHost.value" type="number" min="3" max="60" /></label>
            <label>Guess seconds <input v-model.number="game.mutable.settingsDraft.guessSec" :disabled="!game.isHost.value" type="number" min="5" max="60" /></label>
            <label>Guess cycles <input v-model.number="game.mutable.settingsDraft.guessRounds" :disabled="!game.isHost.value" type="number" min="1" max="5" /></label>
            <label>Hint
              <select v-model="game.mutable.settingsDraft.hintMode" :disabled="!game.isHost.value">
                <option value="none">None</option><option value="bonusDraw">Bonus drawing</option><option value="typedSteer">Typed steer</option>
              </select>
            </label>
            <div v-if="game.isHost.value" class="actions">
              <button class="secondary" @click="updateSettings">Save setup</button>
              <button class="primary" :disabled="snapshot.slots.filter(s => s.present).length < 2" @click="game.send({ type: 'start' })">Start game</button>
            </div>
          </article>
        </section>

        <section v-else class="game-grid">
          <article class="canvas-card">
            <DrawingCanvas
              :strokes="canvasStrokes"
              :active="activeCanvas"
              :turn-id="snapshot.turnId"
              :phase-revision="snapshot.phaseRevision"
              @command="game.send"
            />
            <p v-if="activeCanvas" class="canvas-caption">Your canvas is live — draw boldly.</p>
            <p v-else class="canvas-caption">{{ game.isSpectator.value ? 'Spectator view' : game.isDrawer.value ? 'Your drawing' : 'Watch closely…' }}</p>
          </article>

          <aside class="card play-panel">
            <template v-if="phase === 'CHOOSE'">
              <h2>{{ game.isDrawer.value ? 'Pick your challenge' : 'The drawer is choosing…' }}</h2>
              <div v-if="game.isDrawer.value" class="word-options">
                <button v-for="(option, index) in game.state.drawer?.options" :key="option" @click="choose(index)">{{ option }}</button>
              </div>
              <div v-else class="waiting-pulse"><i/><i/><i/></div>
            </template>

            <template v-else-if="phase === 'DRAW'">
              <h2>{{ game.isDrawer.value ? `Draw: ${game.state.drawer?.word ?? ''}` : 'The first lines appear…' }}</h2>
              <p>{{ game.isDrawer.value ? 'Guessers cannot see the word.' : 'You will submit one guess when drawing time ends.' }}</p>
            </template>

            <template v-else-if="phase === 'GUESS'">
              <h2>Guess {{ snapshot.guessCycle }} of {{ snapshot.settings.guessRounds }}</h2>
              <form v-if="eligibleToGuess" class="guess-form" @submit.prevent="submitGuess">
                <input v-model="guess" maxlength="80" autocomplete="off" placeholder="What is it?" autofocus />
                <button class="primary">Lock guess</button>
              </form>
              <p v-else-if="snapshot.correctSlots.includes(game.state.slot ?? -1)" class="success">You got it. Your answer stays hidden.</p>
              <p v-else-if="snapshot.submittedSlots.includes(game.state.slot ?? -1)">Guess locked. Waiting for everyone else.</p>
              <p v-else>{{ game.isDrawer.value ? 'The players are guessing.' : 'Watching this cycle.' }}</p>
              <div class="chips"><span v-for="slot in snapshot.submittedSlots" :key="slot">{{ snapshot.slots.find(s => s.index === slot)?.name }} ✓</span></div>
            </template>

            <template v-else-if="phase === 'RATE'">
              <h2>{{ game.isDrawer.value ? 'Rate their guesses' : 'The drawer is judging…' }}</h2>
              <div v-if="game.isDrawer.value" class="rating-list">
                <article v-for="item in game.state.drawer?.guesses" :key="item.slot">
                  <div><strong>{{ snapshot.slots.find(s => s.index === item.slot)?.name }}</strong><p>{{ item.text }}</p></div>
                  <span v-if="item.correct" class="success">Correct{{ item.automatic ? ' · exact' : '' }}</span>
                  <div v-else-if="item.rating === null" class="rate-buttons">
                    <button @click="rate(item.slot, 'cold')">Cold</button><button @click="rate(item.slot, 'warm')">Warm</button><button @click="rate(item.slot, 'hot')">Hot</button><button class="correct" @click="confirm(item.slot)">Correct</button>
                  </div>
                  <b v-else>{{ item.rating }}</b>
                </article>
              </div>
            </template>

            <template v-else-if="phase === 'PARTIAL_REVEAL'">
              <h2>How close were they?</h2>
              <ul class="reveal-list">
                <li v-for="item in snapshot.partialReveal" :key="item.slot">
                  <strong>{{ snapshot.slots.find(s => s.index === item.slot)?.name }}</strong>
                  <span v-if="item.kind === 'correct'" class="success">guessed it!</span>
                  <span v-else>{{ item.text }} · <b>{{ item.rating }}</b></span>
                </li>
              </ul>
            </template>

            <template v-else-if="phase === 'HINT'">
              <h2>{{ snapshot.settings.hintMode === 'bonusDraw' ? 'Bonus drawing' : 'A little steer' }}</h2>
              <form v-if="game.isDrawer.value && snapshot.settings.hintMode === 'typedSteer'" class="guess-form" @submit.prevent="submitHint">
                <input v-model="hint" maxlength="80" placeholder="Hint without the answer" /><button class="primary">Send hint</button>
              </form>
              <p v-else-if="snapshot.typedHint">Hint: {{ snapshot.typedHint }}</p>
              <p v-else>{{ game.isDrawer.value ? 'Add a few helpful lines.' : 'The drawer gets one more clue.' }}</p>
            </template>

            <template v-else-if="phase === 'TURN_REVEAL'">
              <p class="eyebrow">The answer was</p><h2 class="answer">{{ game.state.lastReveal?.word ?? snapshot.revealedWord }}</h2>
              <ul class="reveal-list"><li v-for="slot in snapshot.correctSlots" :key="slot"><strong>{{ snapshot.slots.find(s => s.index === slot)?.name }}</strong><span class="success">guessed it</span></li></ul>
            </template>

            <template v-else-if="phase === 'ROUND_END'">
              <p class="eyebrow">Round {{ snapshot.round }} complete</p>
              <h2>Round scores</h2>
              <div class="round-score-table">
                <div class="round-score-header"><span>Player</span><span>This round</span><span>Total</span></div>
                <div v-for="slot in [...snapshot.slots].sort((a,b) => b.roundScore-a.roundScore || b.score-a.score)" :key="slot.index">
                  <strong>{{ slot.name }}</strong><b>+{{ slot.roundScore.toFixed(2) }}</b><span>{{ slot.score.toFixed(2) }}</span>
                </div>
              </div>
              <button v-if="game.isHost.value" class="primary next-round" @click="game.send({ type: 'nextRound' })">Okay · start round {{ snapshot.round + 1 }}</button>
              <p v-else>The host will start the next round when everyone is ready.</p>
            </template>

            <template v-else-if="phase === 'SUSPENDED'">
              <h2>Drawer disconnected</h2><p>Holding the canvas for their 20-second reconnect grace.</p><div class="spinner" />
            </template>

            <template v-else-if="phase === 'GAME_END'">
              <p class="eyebrow">Final results</p><h2>Gallery legends</h2>
              <ol class="leaderboard"><li v-for="slot in [...snapshot.slots].sort((a,b) => b.score-a.score)" :key="slot.index"><strong>{{ slot.name }}</strong><b>{{ slot.score.toFixed(2) }}</b></li></ol>
              <button v-if="game.isHost.value" class="primary" @click="game.send({ type: 'playAgain' })">Play again</button>
            </template>

            <button v-if="game.isHost.value && phase !== 'GAME_END' && presentParticipants === 1" class="danger" @click="game.send({ type: 'forceStop' })">Stop incomplete game</button>
          </aside>

          <aside class="card score-panel">
            <div class="section-heading"><h3>Scoreboard</h3><span>{{ game.isSpectator.value ? 'Spectating' : me?.name }}</span></div>
            <ol class="roster compact"><li v-for="slot in [...snapshot.slots].sort((a,b) => b.score-a.score)" :key="slot.index" :class="{ missing: !slot.present, me: slot.index === game.state.slot }"><span class="avatar">{{ slot.name[0] }}</span><span><strong>{{ slot.name }}</strong><small>{{ slot.index === snapshot.drawerSlot ? 'Drawing' : slot.present ? 'Playing' : 'Missing' }}</small></span><b>{{ slot.score.toFixed(2) }}</b></li></ol>
          </aside>
        </section>
      </template>
    </main>
  </UApp>
</template>
