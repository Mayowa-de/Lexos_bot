import assert from 'node:assert/strict'
import test from 'node:test'
import { parseMeetingCommand, parseMeetingTime, reminderDue, type Meeting } from './meeting.js'

test('parses meeting commands', () => {
  assert.deepEqual(parseMeetingCommand('!meet 2027-01-15 14:30 Team review'), {
    kind: 'schedule', date: '2027-01-15', time: '14:30', title: 'Team review',
  })
  assert.deepEqual(parseMeetingCommand('!meet list'), { kind: 'list' })
  assert.deepEqual(parseMeetingCommand('!meet'), { kind: 'help' })
  assert.equal(parseMeetingCommand('!meeting'), null)
})

test('converts local dates and rejects invalid or ambiguous times', () => {
  assert.equal(parseMeetingTime('2027-01-15', '14:30', 'Africa/Lagos'), Date.parse('2027-01-15T13:30:00Z'))
  assert.equal(parseMeetingTime('2027-02-30', '14:30', 'UTC'), null)
  assert.equal(parseMeetingTime('2027-01-15', '25:00', 'UTC'), null)
  assert.equal(parseMeetingTime('2027-03-14', '02:30', 'America/New_York'), null)
  assert.equal(parseMeetingTime('2027-11-07', '01:30', 'America/New_York'), null)
})

test('reminds only before upcoming meetings and once marked sent', () => {
  const meeting: Meeting = { id: '1', groupJid: 'group', title: 'Review', startsAt: 2_000_000, reminderSent: false }
  assert.equal(reminderDue(meeting, 100_000), false)
  assert.equal(reminderDue(meeting, 200_000), true)
  assert.equal(reminderDue(meeting, 2_000_000), false)
  assert.equal(reminderDue({ ...meeting, reminderSent: true }, 200_000), false)
})
