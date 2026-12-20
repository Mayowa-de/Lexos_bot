import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import type { WASocket } from '@whiskeysockets/baileys'

test('meeting commands and reminder persistence', { timeout: 5000 }, async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'lexos-meeting-test-'))
  process.env.DATA_DIR = directory
  process.env.MONGODB_URI = '' // never use the real database in a test
  const service = await import('./meeting.service.js')
  const { handleMeetingCommands } = await import('../whatsapp/meetingCommands.js')
  const sent: { chat: string; text: string }[] = []
  let notify: (() => void) | undefined
  const delivered = new Promise<void>((resolve) => { notify = resolve })
  const sock = {
    async sendMessage(chat: string, message: { text: string }) {
      sent.push({ chat, text: message.text })
      if (message.text.startsWith('Meeting reminder')) notify?.()
    },
  } as unknown as WASocket
  try {
    assert.equal(await handleMeetingCommands(sock, '123@g.us', '!help'), true)
    assert.match(sent[0]!.text, /Lexos Bot/)
    await service.scheduleMeeting('123@g.us', 'Planning', Date.now() + 600_000)
    service.startMeetingReminders(sock)
    await delivered
    const meetings = await service.listMeetings('123@g.us')
    assert.equal(meetings[0]?.reminderSent, true)
    assert.equal(sent.filter((message) => message.text.startsWith('Meeting reminder')).length, 1)
    assert.equal(sent.at(-1)?.chat, '123@g.us')
    assert.deepEqual(await service.listMeetings('456@g.us'), [])
  } finally {
    service.stopMeetingReminders()
    await fs.unlink(path.join(directory, 'meetings.json')).catch(() => undefined)
    await fs.rmdir(directory)
  }
})
