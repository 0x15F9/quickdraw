import { createApp } from './app'
import { GameService } from './service'

const port = Number(Bun.env.PORT ?? 3000)
const service = new GameService()
const app = createApp(service)

if (import.meta.main) {
  app.listen(port)
  console.info(`Quickdraw listening on http://localhost:${port}`)

  const shutdown = async () => {
    service.stop()
    await app.stop()
    process.exit(0)
  }
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
}

export type App = typeof app
export { app, service }
