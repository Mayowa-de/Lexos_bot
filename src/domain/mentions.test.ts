import assert from 'node:assert/strict'
import test from 'node:test'
import { formatOwnerAlert, isAllMention, summarizeAllMention } from './mentions.js'

const groupJid = '120363000@g.us'
const participants = ['111@s.whatsapp.net', '222@s.whatsapp.net', '333@s.whatsapp.net', '444@s.whatsapp.net']

test('detects @all and @everyone without treating similar names as everyone', () => {
  assert.equal(isAllMention({ text: 'Please @all check this', mentionedJids: [], participantJids: [], groupJid }), true)
  assert.equal(isAllMention({ text: '@everyone standup is moved', mentionedJids: [], participantJids: [], groupJid }), true)
  assert.equal(isAllMention({ text: 'ask @allen later', mentionedJids: [], participantJids: [], groupJid }), false)
})

test('detects a mention of every other participant', () => {
  assert.equal(
    isAllMention({
      text: 'hello',
      mentionedJids: participants.slice(0, 3),
      participantJids: participants,
      groupJid,
    }),
    true,
  )
  assert.equal(
    isAllMention({
      text: 'hello',
      mentionedJids: participants.slice(0, 2),
      participantJids: participants,
      groupJid,
    }),
    false,
  )
})

test('summarizes the message body and formats the owner alert', () => {
  assert.equal(summarizeAllMention('@all Please send the file @2348012345678'), 'Please send the file')
  assert.equal(summarizeAllMention('@everyone'), 'The message only contained the @all mention.')
  const summary = summarizeAllMention(`@all ${'a'.repeat(40)}`, 12)
  assert.equal(summary.endsWith('…'), true)
  assert.equal(summary.length <= 12, true)
  assert.match(formatOwnerAlert({
    groupName: 'Sales',
    senderName: 'Ada',
    senderNumber: '23480111',
    summary: 'Please send the file',
  }), /Group: Sales/)
})
