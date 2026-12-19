export type Meeting = {
  id: string
  groupJid: string
  title: string
  startsAt: number
  reminderSent: boolean
}

export type MeetingCommand =
  | { kind: 'list' }
  | { kind: 'schedule'; date: string; time: string; title: string }
  | { kind: 'help' }

export function parseMeetingCommand(text: string): MeetingCommand | null {
  const command = /^\s*!meet(?:\s+([\s\S]*))?\s*$/i.exec(text)
  if (!command) return null
  const args = (command[1] ?? '').trim()
  if (args.toLowerCase() === 'list') return { kind: 'list' }
  const match = /^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})\s+(.{1,160})$/.exec(args)
  if (!match) return { kind: 'help' }
  return { kind: 'schedule', date: match[1]!, time: match[2]!, title: match[3]!.trim() }
}

function localParts(timestamp: number, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(timestamp)
  const part = (name: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === name)?.value ?? ''
  return part('year') + '-' + part('month') + '-' + part('day') + ' ' + part('hour') + ':' + part('minute')
}

export function parseMeetingTime(date: string, time: string, timeZone: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return null
  const target = date + ' ' + time
  const utc = Date.parse(date + 'T' + time + ':00Z')
  if (!Number.isFinite(utc)) return null
  const candidates = new Set<number>()
  for (const sample of [utc - 86_400_000, utc, utc + 86_400_000]) {
    const local = localParts(sample, timeZone)
    const localAsUtc = Date.parse(local.replace(' ', 'T') + ':00Z')
    const candidate = utc - (localAsUtc - sample)
    if (localParts(candidate, timeZone) === target) candidates.add(candidate)
  }
  // Reject nonexistent or ambiguous local times at daylight-saving transitions.
  return candidates.size === 1 ? [...candidates][0]! : null
}

export function formatMeetingTime(timestamp: number, timeZone: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone, dateStyle: 'medium', timeStyle: 'short',
  }).format(timestamp) + ' (' + timeZone + ')'
}

export function reminderDue(meeting: Meeting, now: number): boolean {
  return !meeting.reminderSent && now < meeting.startsAt && meeting.startsAt - now <= 30 * 60_000
}
