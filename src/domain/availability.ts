export type BusinessHours = {
  timezone: string
  days: string[]
  openMinutes: number
  closeMinutes: number
  openLabel: string
  closeLabel: string
}

export function clockToMinutes(value: string, name: string): number {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value)
  if (!match) {
    throw new Error(`${name} must be HH:MM in 24-hour time. Received "${value}".`)
  }
  return Number(match[1]) * 60 + Number(match[2])
}

function minutesNow(now: Date, timeZone: string): { weekday: string; minutes: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now)

  const weekday = parts.find((part) => part.type === 'weekday')?.value.toLowerCase().slice(0, 3) ?? ''
  let hour = Number(parts.find((part) => part.type === 'hour')?.value)
  const minute = Number(parts.find((part) => part.type === 'minute')?.value)
  if (hour === 24) hour = 0

  return { weekday, minutes: hour * 60 + minute }
}

/**
 * True when `now` falls inside the configured days and clock window.
 * The closing time is exclusive. If close is earlier than open, the window crosses midnight.
 */
export function isWithinBusinessHours(now: Date, hours: BusinessHours): boolean {
  const { weekday, minutes } = minutesNow(now, hours.timezone)
  if (!hours.days.includes(weekday)) return false
  if (hours.openMinutes === hours.closeMinutes) return true
  if (hours.openMinutes < hours.closeMinutes) {
    return minutes >= hours.openMinutes && minutes < hours.closeMinutes
  }
  return minutes >= hours.openMinutes || minutes < hours.closeMinutes
}

export function isOwnerAvailable(away: boolean, withinBusinessHours: boolean): boolean {
  return !away && withinBusinessHours
}

export function unavailableReason(away: boolean, withinBusinessHours: boolean): string | null {
  if (away && !withinBusinessHours) return 'Away mode is on, and it is outside business hours.'
  if (away) return 'Away mode is on.'
  if (!withinBusinessHours) return 'Outside business hours.'
  return null
}
