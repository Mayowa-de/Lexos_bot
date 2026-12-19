import { isJidGroup, type WASocket } from '@whiskeysockets/baileys'
import { env } from '../config/env.js'
import { formatMeetingTime, parseMeetingCommand, parseMeetingTime } from '../domain/meeting.js'
import { listMeetings, meetingNotice, scheduleMeeting } from '../services/meeting.service.js'

const timezone = env.businessHours.timezone
const help = [
  'Lexos Bot',
  'I help with business availability, group mentions, KJV Bible verses and group meetings.',
  '',
  '!help — show this guide',
  '!bible John 3:16 — get a KJV verse',
  '!bible John 3:16-19 — get a verse range',
  '!meet YYYY-MM-DD HH:mm Meeting title — schedule a group meeting',
  '!meet list — list upcoming meetings in this group',
  'Meeting times use ' + timezone + '. I post a reminder 30 minutes before the meeting.',
].join('\n')
const usage = 'Use !meet YYYY-MM-DD HH:mm Meeting title or !meet list. Times use ' + timezone + '.'

export async function handleMeetingCommands(sock: WASocket, chat: string, text: string): Promise<boolean> {
  if (/^\s*!help\s*$/i.test(text)) {
    await sock.sendMessage(chat, { text: help })
    return true
  }
  const command = parseMeetingCommand(text)
  if (!command) return false
  if (!isJidGroup(chat)) {
    await sock.sendMessage(chat, { text: 'Please use !meet in the group where the meeting should be announced.' })
    return true
  }
  if (command.kind === 'help') {
    await sock.sendMessage(chat, { text: usage })
    return true
  }
  if (command.kind === 'list') {
    const meetings = await listMeetings(chat)
    const lines = meetings.slice(0, 20).map((m) => m.title + ' — ' + formatMeetingTime(m.startsAt, timezone))
    await sock.sendMessage(chat, { text: lines.length ? 'Upcoming meetings\n' + lines.join('\n') : 'No upcoming meetings in this group.' })
    return true
  }
  const startsAt = parseMeetingTime(command.date, command.time, timezone)
  if (!command.title || startsAt === null || startsAt <= Date.now()) {
    await sock.sendMessage(chat, { text: 'Please choose a valid future date and time. ' + usage })
    return true
  }
  const meeting = await scheduleMeeting(chat, command.title, startsAt)
  await sock.sendMessage(chat, { text: meetingNotice(meeting) })
  return true
}
