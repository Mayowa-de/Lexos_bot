import express, { type ErrorRequestHandler } from 'express'
import { createLogger } from './lib/logger.js'
import { requireApiKey } from './http/middleware/apiKey.js'
import { dashboardRouter } from './http/routes/dashboard.route.js'
import { healthRouter } from './http/routes/health.route.js'
import { statusRouter } from './http/routes/status.route.js'

const log = createLogger('http')

const reportError: ErrorRequestHandler = (error, _req, res, _next) => {
  log.error('request failed', error)
  if (res.headersSent) return
  res.status(500).json({ error: 'Something went wrong while handling that request.' })
}

export function createApp() {
  const app = express()
  app.disable('x-powered-by')
  app.use(express.json({ limit: '16kb' }))
  app.use(dashboardRouter)
  app.use(healthRouter)
  app.use('/api', requireApiKey, statusRouter)
  app.use(reportError)
  return app
}
