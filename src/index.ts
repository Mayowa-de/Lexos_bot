import { createApp } from './app.js'
import { env } from './config/env.js'
import { createLogger } from './lib/logger.js'
import { startWhatsApp } from './whatsapp/connection.js'

const log = createLogger('boot')

const app = createApp()
app.listen(env.port, () => {
  log.info(`Dashboard is at http://localhost:${env.port}`)
})

startWhatsApp().catch((error: unknown) => {
  log.error('WhatsApp failed to start', error)
  process.exit(1)
})
