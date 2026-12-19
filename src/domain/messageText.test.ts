import assert from 'node:assert/strict'
import test from 'node:test'
import type { WAMessage } from '@whiskeysockets/baileys'
import { getMentionedJids, getMessageText, isRecentMessage } from './messageText.js'

test('reads conversation text and extended-text mentions', () => {
  assert.equal(getMessageText({ conversation: 'Hello there' }), 'Hello there')
  assert.equal(
    getMessageText({
      extendedTextMessage: {
        text: '@all invoice is ready',
        contextInfo: { mentionedJid: ['111@s.whatsapp.net', '222@s.whatsapp.net'] },
      },
    }),
    '@all invoice is ready',
  )
  assert.deepEqual(
    getMentionedJids({
      extendedTextMessage: {
        text: '@all invoice is ready',
        contextInfo: { mentionedJid: ['111@s.whatsapp.net', '111@s.whatsapp.net'] },
      },
    }),
    ['111@s.whatsapp.net'],
  )
})

test('accepts messages from the last two minutes', () => {
  const now = Date.parse('2026-01-05T10:00:00Z')
  const recent = Math.floor(now / 1000) - 30
  const old = Math.floor(now / 1000) - 180
  assert.equal(isRecentMessage(recent as WAMessage['messageTimestamp'], 120, now), true)
  assert.equal(isRecentMessage(old as WAMessage['messageTimestamp'], 120, now), false)
})
