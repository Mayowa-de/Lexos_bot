import { randomUUID } from 'node:crypto'
import { type WASocket } from '@whiskeysockets/baileys'
import { env } from '../config/env.js'
import { type Meeting, reminderDue } from '../domain/meeting.js'
import { createLogger } from '../lib/logger.js'
import { updateMeetings } from '../store/meetings.store.js'
import { formatMeetingTime } from '../domain/meeting.js'

const log = createLogger('meetings')
const timezone = env.businessHours.timezone
let timer: NodeJS.Timeout | null = null
let activeSocket: WASocket | null = null
let ticking = false

export async function scheduleMeeting(groupJid: string, title: string, startsAt: number): Promise<Meeting> {
  const meeting: Meeting = { id: randomUUID(), groupJid, title, startsAt, reminderSent: false }
  return updateMeetings((meetings) => {
    if (startsAt <= Date.now()) throw new Error('Meeting must be in the future.')
    meetings.push(meeting)
    return { result: meeting, changed: true }
  })
}

export async function listMeetings(groupJid: string): Promise<Meeting[]> {
  return updateMeetings((meetings) => ({
    result: meetings.filter((m) => m.groupJid === groupJid && m.startsAt > Date.now())
      .sort((a, b) => a.startsAt - b.startsAt),
    changed: false,
  }))
}

export function meetingNotice(meeting: Meeting, reminder = false): string {
  return (reminder ? 'Meeting reminder' : 'Meeting scheduled') + '\n' +
    meeting.title + '\n' + formatMeetingTime(meeting.startsAt, timezone)
}

export function startMeetingReminders(sock: WASocket): void {
  stopMeetingReminders()
  activeSocket = sock
  timer = setInterval(() => { void tick(sock) }, 15_000)
  timer.unref()
  void tick(sock)
}

export function stopMeetingReminders(): void {
  if (timer) clearInterval(timer)
  timer = null
  activeSocket = null
}

async function tick(sock: WASocket): Promise<void> {
  if (ticking || activeSocket !== sock) return
  ticking = true
  try {
    await updateMeetings(async (meetings) => {
      let changed = false
      for (const meeting of meetings) {
        if (activeSocket !== sock) break
        if (!reminderDue(meeting, Date.now())) continue
        try {
          await sock.sendMessage(meeting.groupJid, { text: meetingNotice(meeting, true) })
          meeting.reminderSent = true
          changed = true
        } catch {
          log.warn('Meeting reminder delivery failed; will retry before the meeting', { meetingId: meeting.id })
        }
      }
      return { result: undefined, changed }
    })
  } catch (error) {
    log.error('Meeting reminder check failed', error)
  } finally {
    ticking = false
  }
}
