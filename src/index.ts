import { createApp } from './app.js'
import { env } from './config/env.js'
import { createLogger } from './lib/logger.js'
import { startWhatsApp } from './whatsapp/connection.js'

const log = createLogger('boot')

const app = createApp()
app.listen(env.port, () => {
  const lines = ['Lexos Bot', 'Dashboard: http://localhost:' + env.port]
  const width = Math.max(...lines.map((line) => line.length))
  const border = '+' + '-'.repeat(width + 2) + '+'
  console.log([border, ...lines.map((line) => '| ' + line.padEnd(width) + ' |'), border].join('\n'))
})

startWhatsApp().catch((error: unknown) => {
  log.error('WhatsApp failed to start', error)
  process.exit(1)
})
