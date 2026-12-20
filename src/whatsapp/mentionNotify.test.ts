import assert from 'node:assert/strict'
import test from 'node:test'
import type { WASocket } from '@whiskeysockets/baileys'

process.env.API_KEY = 'test-api-key'
process.env.MONGODB_URI = '' // never use the real database in a test
process.env.OWNER_PHONE = '2348000000001'
delete process.env.ALERT_PHONE
delete process.env.NTFY_TOPIC
delete process.env.TELEGRAM_BOT_TOKEN
delete process.env.TELEGRAM_CHAT_ID

const { notifyOwnerOfAllMention } = await import('./mentionNotify.js')
type PushChannel = import('../services/pushAlert.service.js').PushChannel

const alert = { groupName: 'Sales', senderName: 'Ada', senderNumber: '23480111', text: '@all Please send the file' }

function fakeSocket(linkedId: string) {
  const sent: { jid: string; text: string }[] = []
  const sock = {
    user: { id: linkedId },
    async sendMessage(jid: string, message: { text: string }) {
      sent.push({ jid, text: message.text })
    },
  } as unknown as WASocket
  return { sock, sent }
}

function fakePush(name: PushChannel['name'], fail = false) {
  const got: { title: string; body: string }[] = []
  const channel: PushChannel = {
    name,
    async send(input) {
      if (fail) throw new Error('down')
      got.push(input)
    },
  }
  return { channel, got }
}

test('bot linked to the owner number: push channel is used instead of the silent self chat', async () => {
  const { sock, sent } = fakeSocket('2348000000001:12@s.whatsapp.net')
  const push = fakePush('ntfy')
  assert.deepEqual(await notifyOwnerOfAllMention(sock, alert, [push.channel]), ['ntfy'])
  assert.equal(sent.length, 0)
  assert.equal(push.got[0]?.title, '@all in Sales')
  assert.match(push.got[0]!.body, /Summary: Please send the file/)
})

test('bot linked to the owner number with no push channel still writes to the self chat', async () => {
  const { sock, sent } = fakeSocket('2348000000001:12@s.whatsapp.net')
  assert.deepEqual(await notifyOwnerOfAllMention(sock, alert, []), ['whatsapp'])
  assert.equal(sent[0]?.jid, '2348000000001@s.whatsapp.net')
})

test('bot on a different number sends WhatsApp and push, and one failure does not block the other', async () => {
  const { sock, sent } = fakeSocket('2348099999999:3@s.whatsapp.net')
  const broken = fakePush('telegram', true)
  assert.deepEqual(await notifyOwnerOfAllMention(sock, { ...alert, sentAtLabel: '20 Dec 2026, 10:00' }, [broken.channel]), ['whatsapp'])
  assert.match(sent[0]!.text, /Sent: 20 Dec 2026, 10:00/)
})

test('throws when every channel fails', async () => {
  const { sock } = fakeSocket('2348000000001:12@s.whatsapp.net')
  await assert.rejects(notifyOwnerOfAllMention(sock, alert, [fakePush('ntfy', true).channel]))
})
