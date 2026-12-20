import { Router } from 'express'
import { getWhatsAppStatus } from '../../whatsapp/connection.js'

export const healthRouter = Router()

healthRouter.get('/health', (_req, res) => {
  res.json({ ok: true, whatsapp: getWhatsAppStatus() })
})
