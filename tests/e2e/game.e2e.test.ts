import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { chromium, type Browser, type Page } from 'playwright-core'
import { existsSync } from 'node:fs'

const port = 43127
const origin = `http://127.0.0.1:${port}`
const chromePath = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser'
].find((candidate): candidate is string => Boolean(candidate && existsSync(candidate)))
let server: ReturnType<typeof Bun.spawn> | null = null
let browser: Browser | null = null
let page: Page | null = null

const waitForHealth = async () => {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const response = await fetch(`${origin}/health`)
      if (response.ok) return
    } catch { /* server is still starting */ }
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  throw new Error('Quickdraw server did not become healthy')
}

const createClient = async (key: string, name: string, token?: string) => {
  await page!.evaluate(async ({ key, name, token, port }) => {
    const global = window as typeof window & { __quickdrawTest?: { clients: Record<string, { ws: WebSocket; messages: any[] }> } }
    global.__quickdrawTest ??= { clients: {} }
    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/game`)
      const client = { ws, messages: [] as any[] }
      global.__quickdrawTest!.clients[key] = client
      const timeout = setTimeout(() => reject(new Error(`Client ${key} did not join`)), 5_000)
      ws.addEventListener('open', () => ws.send(JSON.stringify(token ? { type: 'join', name, token } : { type: 'join', name })))
      ws.addEventListener('message', (event) => {
        const message = JSON.parse(String(event.data))
        client.messages.push(message)
        if (message.type === 'welcome') {
          clearTimeout(timeout)
          resolve()
        }
      })
      ws.addEventListener('error', () => reject(new Error(`Client ${key} socket failed`)))
    })
  }, { key, name, token, port })
}

const send = async (key: string, command: unknown) => {
  await page!.evaluate(({ key, command }) => {
    const clients = (window as any).__quickdrawTest.clients
    clients[key].ws.send(JSON.stringify(command))
  }, { key, command })
}

const latestSnapshot = async (key: string) => page!.evaluate((key) => {
  const messages = (window as any).__quickdrawTest.clients[key].messages
  return [...messages].reverse().find((message: any) => message.type === 'snapshot')?.snapshot ?? null
}, key)

const latestMessage = async (key: string, type: string) => page!.evaluate(({ key, type }) => {
  const messages = (window as any).__quickdrawTest.clients[key].messages
  return [...messages].reverse().find((message: any) => message.type === type) ?? null
}, { key, type })

const waitPhase = async (key: string, phase: string, priorTurnId?: number) => {
  await page!.waitForFunction(({ key, phase, priorTurnId }) => {
    const messages = (window as any).__quickdrawTest.clients[key].messages
    const snapshot = [...messages].reverse().find((message: any) => message.type === 'snapshot')?.snapshot
    return snapshot?.phase === phase && (priorTurnId === undefined || snapshot.turnId !== priorTurnId)
  }, { key, phase, priorTurnId }, { timeout: 20_000 })
  return latestSnapshot(key)
}

beforeAll(async () => {
  if (!chromePath) throw new Error('Chrome was not found. Set CHROME_PATH to run the browser journey.')
  const build = Bun.spawn(['bun', '--filter', '@quickdraw/client', 'build'], { cwd: process.cwd(), stdout: 'pipe', stderr: 'pipe' })
  if (await build.exited !== 0) throw new Error(`Client build failed: ${await new Response(build.stderr).text()}`)
  server = Bun.spawn(['bun', 'packages/server/src/index.ts'], {
    cwd: process.cwd(),
    env: { ...process.env, PORT: String(port) },
    stdout: 'pipe',
    stderr: 'pipe'
  })
  await waitForHealth()
  browser = await chromium.launch({ executablePath: chromePath, headless: true })
  page = await browser.newPage()
  await page.goto(`${origin}/health`)
}, 30_000)

afterAll(async () => {
  await browser?.close()
  server?.kill()
  await server?.exited
})

describe('single-session browser journey', () => {
  test('completes reconnect, multi-cycle game, spectator claim, and play again', async () => {
    await createClient('a', 'Ada')
    await createClient('b', 'Ben')
    const bWelcome = await latestMessage('b', 'welcome')
    expect(bWelcome.token).toBeString()

    await page!.evaluate(() => (window as any).__quickdrawTest.clients.b.ws.close())
    await page!.waitForFunction(() => {
      const messages = (window as any).__quickdrawTest.clients.a.messages
      return [...messages].reverse().find((message: any) => message.type === 'snapshot')?.snapshot?.slots?.[1]?.present === false
    })
    await createClient('b2', 'Ben', bWelcome.token)
    expect((await latestSnapshot('b2')).slots[1].present).toBe(true)

    await send('a', { type: 'setSettings', settings: { rounds: 1, chooseSec: 2, drawSec: 3, guessSec: 5, guessRounds: 2, hintMode: 'none' } })
    await send('a', { type: 'start' })
    let chooseSnapshot = await waitPhase('a', 'CHOOSE')
    await createClient('spectator', 'Sid')
    expect((await latestMessage('spectator', 'welcome')).actor).toBe('spectator')

    const keyForSlot = (slot: number) => slot === 0 ? 'a' : 'b2'
    let drawerKey = keyForSlot(chooseSnapshot.drawerSlot)
    let guesserKey = drawerKey === 'a' ? 'b2' : 'a'
    let privateChoice = await latestMessage(drawerKey, 'wordOptions')
    await send(drawerKey, { type: 'chooseWord', turnId: chooseSnapshot.turnId, optionIndex: 0 })
    let guessSnapshot = await waitPhase('a', 'GUESS')
    await send(guesserKey, { type: 'submitGuess', turnId: guessSnapshot.turnId, cycle: 1, text: 'definitely wrong' })
    await waitPhase('a', 'RATE')
    await send(drawerKey, { type: 'rateGuess', turnId: guessSnapshot.turnId, cycle: 1, slot: guessSnapshot.drawerSlot === 0 ? 1 : 0, rating: 'hot' })
    await waitPhase('a', 'PARTIAL_REVEAL')
    guessSnapshot = await waitPhase('a', 'GUESS')
    const spectatorBeforeReveal = await page!.evaluate(() => JSON.stringify((window as any).__quickdrawTest.clients.spectator.messages))
    expect(spectatorBeforeReveal).not.toContain(privateChoice.options[0])
    await send(guesserKey, { type: 'submitGuess', turnId: guessSnapshot.turnId, cycle: 2, text: privateChoice.options[0] })
    const firstReveal = await waitPhase('a', 'TURN_REVEAL')
    expect((await latestMessage('spectator', 'turnReveal')).word).toBe(privateChoice.options[0])

    chooseSnapshot = await waitPhase('a', 'CHOOSE', firstReveal.turnId)
    drawerKey = keyForSlot(chooseSnapshot.drawerSlot)
    guesserKey = drawerKey === 'a' ? 'b2' : 'a'
    privateChoice = await latestMessage(drawerKey, 'wordOptions')
    await send(drawerKey, { type: 'chooseWord', turnId: chooseSnapshot.turnId, optionIndex: 0 })
    guessSnapshot = await waitPhase('a', 'GUESS')
    await send(guesserKey, { type: 'submitGuess', turnId: guessSnapshot.turnId, cycle: 1, text: privateChoice.options[0] })
    await waitPhase('a', 'TURN_REVEAL')
    await waitPhase('a', 'GAME_END')

    await send('b2', { type: 'leave' })
    await send('spectator', { type: 'claimSlot', slot: 1 })
    await page!.waitForFunction(() => {
      const messages = (window as any).__quickdrawTest.clients.spectator.messages
      return messages.some((message: any) => message.type === 'welcome' && message.actor === 'slot' && message.slot === 1)
    })
    const claimed = await latestMessage('spectator', 'welcome')
    expect(claimed).toMatchObject({ actor: 'slot', slot: 1 })
    await send('a', { type: 'playAgain' })
    expect((await waitPhase('a', 'LOBBY')).slots).toHaveLength(2)

    await page!.goto(origin)
    expect(await page!.locator('h1').textContent()).toContain('Quickdraw')
  }, 60_000)
})
