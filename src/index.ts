import { createApp } from './app.js'
import { env } from './config/env.js'
import { closeMongo } from './db/mongo.js'
import { createLogger } from './lib/logger.js'
import { startKeepAlive, stopKeepAlive } from './services/keepAlive.service.js'
import { startWhatsApp, stopWhatsApp } from './whatsapp/connection.js'

const log = createLogger('boot')

// Baileys runs background tasks (retry requests, key fetches) that can reject with errors nobody
// catches. Node would exit on those and Render would restart the bot, which replays old messages.
process.on('unhandledRejection', (reason) => log.error('unhandled rejection (bot kept running)', reason))
process.on('uncaughtException', (error) => log.error('uncaught exception (bot kept running)', error))

const app = createApp()
const server = app.listen(env.port, () => {
  const lines = [
    'Lexos Bot',
    'Dashboard: http://localhost:' + env.port,
    'Storage: ' + (env.mongodbUri ? 'MongoDB (' + env.mongodbDb + ')' : 'local folders'),
  ]
  const width = Math.max(...lines.map((line) => line.length))
  const border = '+' + '-'.repeat(width + 2) + '+'
  console.log([border, ...lines.map((line) => '| ' + line.padEnd(width) + ' |'), border].join('\n'))
  startKeepAlive()
})

startWhatsApp().catch((error: unknown) => {
  log.error('WhatsApp failed to start', error)
  process.exit(1)
})

// Render sends SIGTERM before stopping or replacing the instance. Close the socket
// without logging out so the saved session is reused by the next instance.
let shuttingDown = false
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return
  shuttingDown = true
  log.info(`received ${signal}, shutting down`)
  stopKeepAlive()
  stopWhatsApp()
  server.close()
  await new Promise((resolve) => setTimeout(resolve, 500))
  await closeMongo().catch((error: unknown) => log.warn('could not close MongoDB cleanly', error))
  process.exit(0)
}

process.on('SIGTERM', () => void shutdown('SIGTERM'))
process.on('SIGINT', () => void shutdown('SIGINT'))
