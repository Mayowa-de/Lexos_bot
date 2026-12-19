import { createApp } from './app.js'
import { env } from './config/env.js'
import { createLogger } from './lib/logger.js'
import { getSocket, startWhatsApp } from './whatsapp/connection.js'

const log = createLogger('boot')

// Baileys runs background tasks (retry requests, key fetches) that can reject with errors
// nobody catches. Node would exit on those, so log them and keep the bot running.
process.on('unhandledRejection', (reason) => {
  log.error('unhandled rejection (bot kept running)', reason)
})
process.on('uncaughtException', (error) => {
  log.error('uncaught exception (bot kept running)', error)
})

const app = createApp()

const server = app.listen(env.port, () => {
  const lines = ['Lexos Bot', 'Dashboard: http://localhost:' + env.port]
  const width = Math.max(...lines.map((line) => line.length))
  const border = '+' + '-'.repeat(width + 2) + '+'
  console.log([border, ...lines.map((line) => '| ' + line.padEnd(width) + ' |'), border].join('\n'))
})

server.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code === 'EADDRINUSE') {
    log.error(
      `Port ${env.port} is already in use. Another copy of the bot is probably still running. ` +
        'Stop it first (PowerShell: taskkill /F /IM node.exe). Two copies on one WhatsApp session log each other out.',
    )
  } else {
    log.error('HTTP server error', error)
  }
  process.exit(1)
})

// If the first start fails (for example a network error while fetching the WhatsApp version),
// try again instead of leaving the bot offline. Later disconnects are handled by connection.ts.
async function bootWhatsApp(attempt = 1): Promise<void> {
  try {
    await startWhatsApp()
  } catch (error: unknown) {
    const delaySeconds = Math.min(10 * attempt, 60)
    log.error(`WhatsApp failed to start (attempt ${attempt}). Retrying in ${delaySeconds}s.`, error)
    setTimeout(() => void bootWhatsApp(attempt + 1), delaySeconds * 1000)
  }
}

void bootWhatsApp()

// Hosts like Render send SIGTERM on every redeploy. Closing the socket cleanly avoids
// leaving a half-open session behind.
let shuttingDown = false

function shutdown(signal: string): void {
  if (shuttingDown) return
  shuttingDown = true
  log.info(`${signal} received, shutting down`)

  getSocket()?.end(undefined)
  server.close(() => process.exit(0))

  // Don't hang forever if a connection refuses to close.
  setTimeout(() => process.exit(0), 5_000).unref()
}

process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGTERM', () => shutdown('SIGTERM'))