import { ClientCommandSchema, type ClientCommand } from '@quickdraw/shared'
import { Elysia } from 'elysia'
import { GameService } from './service'

export const createApp = (service = new GameService()) => {
  const clientDist = new URL('../../client/dist/', import.meta.url).pathname

  return new Elysia({
    normalize: false,
    websocket: {
      maxPayloadLength: 64 * 1024,
      backpressureLimit: 256 * 1024,
      closeOnBackpressureLimit: true,
      idleTimeout: 120,
      sendPings: true
    }
  })
    .get('/health', () => ({ ok: true, phase: service.state.phase }))
    .ws('/game', {
      body: ClientCommandSchema,
      open(ws) {
        service.connect(ws.id, {
          send: (payload) => ws.raw.send(payload),
          close: (code, reason) => ws.raw.close(code, reason)
        })
      },
      message(ws, message) {
        service.receive(ws.id, message as ClientCommand)
      },
      close(ws) {
        service.disconnect(ws.id)
      }
    })
    .get('/assets/:file', ({ params, status }) => {
      const safeName = params.file.replace(/[^a-zA-Z0-9._-]/g, '')
      const asset = Bun.file(`${clientDist}assets/${safeName}`)
      return asset.size > 0 ? asset : status(404, 'Not found')
    })
    .get('/', () => Bun.file(`${clientDist}index.html`))
    .get('/*', () => Bun.file(`${clientDist}index.html`))
}
