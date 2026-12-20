import assert from 'node:assert/strict'
import test from 'node:test'
import type { WAMessage, WASocket } from '@whiskeysockets/baileys'

process.env.API_KEY = 'test-api-key'
process.env.OWNER_PHONE = '2348000000001'
process.env.MENTION_MAX_AGE_MINUTES = '60'
delete process.env.ALERT_PHONE
delete process.env.NTFY_TOPIC
delete process.env.TELEGRAM_BOT_TOKEN
delete process.env.TELEGRAM_CHAT_ID

const { handleIncomingMessages } = await import('./inbound.js')

const sent: { jid: string; text: string }[] = []
const sock = {
  user: { id: '2348099999999:3@s.whatsapp.net' },
  async groupMetadata() {
    return { subject: 'Sales', participants: [{ id: '1@s.whatsapp.net' }, { id: '2@s.whatsapp.net' }] }
  },
  async sendMessage(jid: string, message: { text: string }) {
    sent.push({ jid, text: message.text })
  },
} as unknown as WASocket

let counter = 0
function groupMessage(text: string, ageSeconds: number, fromMe = false): WAMessage {
  return {
    key: { id: `msg-${++counter}`, remoteJid: '120363@g.us', fromMe, participant: '2348011111111@s.whatsapp.net' },
    message: { conversation: text },
    messageTimestamp: Math.floor(Date.now() / 1000) - ageSeconds,
    pushName: 'Ada',
  } as WAMessage
}

test('live @all in a group alerts the owner', async () => {
  sent.length = 0
  await handleIncomingMessages(sock, { type: 'notify', messages: [groupMessage('@all meeting now', 1)] })
  assert.equal(sent.length, 1)
  assert.equal(sent[0]!.jid, '2348000000001@s.whatsapp.net')
  assert.match(sent[0]!.text, /Group: Sales\nFrom: Ada \(2348011111111\)\nSummary: meeting now/)
})

test('@all queued while the bot was asleep still alerts, marked as late', async () => {
  sent.length = 0
  await handleIncomingMessages(sock, { type: 'append', messages: [groupMessage('@everyone pay dues', 30 * 60)] })
  assert.equal(sent.length, 1)
  assert.match(sent[0]!.text, /Sent: .*\(delivered late\)/)
})

test('skips our own messages, normal messages, and @all older than MENTION_MAX_AGE_MINUTES', async () => {
  sent.length = 0
  await handleIncomingMessages(sock, {
    type: 'append',
    messages: [groupMessage('@all from me', 5, true), groupMessage('hello', 5), groupMessage('@all old', 2 * 60 * 60)],
  })
  await handleIncomingMessages(sock, { type: 'notify', messages: [groupMessage('just chatting', 1)] })
  assert.equal(sent.length, 0)
})
