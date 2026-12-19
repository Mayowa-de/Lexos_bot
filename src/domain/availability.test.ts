import assert from 'node:assert/strict'
import test from 'node:test'
import {
  isOwnerAvailable,
  isWithinBusinessHours,
  unavailableReason,
  type BusinessHours,
} from './availability.js'

const hours: BusinessHours = {
  timezone: 'UTC',
  days: ['mon', 'tue', 'wed', 'thu', 'fri'],
  openMinutes: 9 * 60,
  closeMinutes: 17 * 60,
  openLabel: '09:00',
  closeLabel: '17:00',
}

test('business hours include a weekday afternoon and exclude evenings and weekends', () => {
  assert.equal(isWithinBusinessHours(new Date('2026-01-05T10:00:00Z'), hours), true)
  assert.equal(isWithinBusinessHours(new Date('2026-01-05T16:59:00Z'), hours), true)
  assert.equal(isWithinBusinessHours(new Date('2026-01-05T17:00:00Z'), hours), false)
  assert.equal(isWithinBusinessHours(new Date('2026-01-05T08:59:00Z'), hours), false)
  assert.equal(isWithinBusinessHours(new Date('2026-01-04T10:00:00Z'), hours), false)
})

test('a close time before open time counts the hours after midnight', () => {
  const overnight: BusinessHours = { ...hours, openMinutes: 22 * 60, closeMinutes: 6 * 60 }
  assert.equal(isWithinBusinessHours(new Date('2026-01-06T23:00:00Z'), overnight), true)
  assert.equal(isWithinBusinessHours(new Date('2026-01-07T05:30:00Z'), overnight), true)
  assert.equal(isWithinBusinessHours(new Date('2026-01-07T12:00:00Z'), overnight), false)
})

test('the owner is available only when they are not away and the shop is open', () => {
  assert.equal(isOwnerAvailable(false, true), true)
  assert.equal(isOwnerAvailable(true, true), false)
  assert.equal(isOwnerAvailable(false, false), false)
  assert.equal(unavailableReason(true, false), 'Away mode is on, and it is outside business hours.')
  assert.equal(unavailableReason(false, true), null)
})
