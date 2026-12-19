import { env } from '../config/env.js'
import { isOwnerAvailable, isWithinBusinessHours, unavailableReason } from '../domain/availability.js'
import { readAway } from '../store/ownerStatus.store.js'

export async function getAvailability(now = new Date()) {
  const away = await readAway()
  const withinBusinessHours = isWithinBusinessHours(now, env.businessHours)
  return {
    away,
    withinBusinessHours,
    available: isOwnerAvailable(away, withinBusinessHours),
    reason: unavailableReason(away, withinBusinessHours),
    businessHours: {
      timezone: env.businessHours.timezone,
      days: env.businessHours.days,
      open: env.businessHours.openLabel,
      close: env.businessHours.closeLabel,
    },
  }
}
