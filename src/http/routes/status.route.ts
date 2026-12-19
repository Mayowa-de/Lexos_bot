import { Router } from 'express'
import { env } from '../../config/env.js'
import { getAvailability } from '../../services/availability.service.js'
import { writeAway } from '../../store/ownerStatus.store.js'
import { getWhatsAppPairingCode, getWhatsAppStatus, hasLoginQr, loginQrDataUrl } from '../../whatsapp/connection.js'
import { asyncRoute } from '../asyncRoute.js'

export const statusRouter = Router()

statusRouter.get('/status', asyncRoute(async (_req, res) => {
  const availability = await getAvailability()
  res.json({
    whatsapp: getWhatsAppStatus(),
    hasQr: hasLoginQr(),
    pairingCode: getWhatsAppPairingCode(),
    ownerPhone: env.ownerPhone,
    ...availability,
  })
}))

statusRouter.post('/away', asyncRoute(async (req, res) => {
  const away = req.body?.away
  if (typeof away !== 'boolean') {
    res.status(400).json({ error: 'Body must be { "away": true } or { "away": false }.' })
    return
  }
  await writeAway(away)
  const availability = await getAvailability()
  res.json(availability)
}))

statusRouter.get('/qr', asyncRoute(async (_req, res) => {
  const dataUrl = await loginQrDataUrl()
  if (!dataUrl) {
    res.status(204).send()
    return
  }
  res.json({ dataUrl })
}))
