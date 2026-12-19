import 'dotenv/config'
import { clockToMinutes, type BusinessHours } from '../domain/availability.js'

const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const
const LOG_LEVELS = ['debug', 'info', 'warn', 'error'] as const

export type LogLevel = (typeof LOG_LEVELS)[number]

export type AppEnv = {
  port: number
  apiKey: string
  bibleApiUrl: string
  bibleTranslation: 'kjv'
  ownerPhone: string
  awayMessage: string
  cooldownMinutes: number
  logLevel: LogLevel
  authDir: string
  dataDir: string
  businessHours: BusinessHours
}

function read(name: string, fallback?: string): string {
  const value = process.env[name]?.trim()
  if (value) return value
  if (fallback !== undefined) return fallback
  throw new Error(`Missing ${name}. Copy .env.example to .env and set it.`)
}

function readInt(name: string, fallback: number, min: number, max: number): number {
  const raw = process.env[name]?.trim()
  const value = raw ? Number(raw) : fallback
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be a whole number from ${min} to ${max}.`)
  }
  return value
}

function readTimezone(value: string): string {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value }).format(new Date())
  } catch {
    throw new Error(`TIMEZONE is not a valid IANA timezone: "${value}".`)
  }
  return value
}

function readDays(value: string): string[] {
  const days = value
    .split(',')
    .map((day) => day.trim().toLowerCase().slice(0, 3))
    .filter(Boolean)
  if (days.length === 0 || days.some((day) => !WEEKDAYS.includes(day as (typeof WEEKDAYS)[number]))) {
    throw new Error('BUSINESS_DAYS must be a comma-separated list such as mon,tue,wed,thu,fri.')
  }
  return days
}

function readLogLevel(value: string): LogLevel {
  if (!LOG_LEVELS.includes(value as LogLevel)) {
    throw new Error('LOG_LEVEL must be debug, info, warn, or error.')
  }
  return value as LogLevel
}

function readBibleTranslation(): 'kjv' {
  if (read('BIBLE_TRANSLATION', 'kjv').toLowerCase() !== 'kjv') {
    throw new Error('BIBLE_TRANSLATION must be kjv.')
  }
  return 'kjv'
}

function loadEnv(): AppEnv {
  const apiKey = read('API_KEY')
  if (apiKey.length < 8) {
    throw new Error('API_KEY must be at least 8 characters.')
  }

  const ownerPhone = read('OWNER_PHONE').replace(/\D/g, '')
  if (ownerPhone.length < 8) {
    throw new Error('OWNER_PHONE must include the country code and be digits only.')
  }

  const openLabel = read('BUSINESS_OPEN', '09:00')
  const closeLabel = read('BUSINESS_CLOSE', '17:00')
  const timezone = readTimezone(read('TIMEZONE', 'UTC'))

  return {
    port: readInt('PORT', 3000, 1, 65535),
    apiKey,
    bibleApiUrl: read('BIBLE_API_URL', 'https://bible-api.com/').replace(/\/?$/, '/'),
    bibleTranslation: readBibleTranslation(),
    ownerPhone,
    awayMessage: read(
      'AWAY_MESSAGE',
      "Hello, thanks for your message. I'm not online right now, but I will reply to you later.",
    ),
    cooldownMinutes: readInt('COOLDOWN_MINUTES', 60, 0, 10_080),
    logLevel: readLogLevel(read('LOG_LEVEL', 'info')),
    authDir: read('AUTH_DIR', 'auth'),
    dataDir: read('DATA_DIR', 'data'),
    businessHours: {
      timezone,
      days: readDays(read('BUSINESS_DAYS', 'mon,tue,wed,thu,fri')),
      openMinutes: clockToMinutes(openLabel, 'BUSINESS_OPEN'),
      closeMinutes: clockToMinutes(closeLabel, 'BUSINESS_CLOSE'),
      openLabel,
      closeLabel,
    },
  }
}

export const env = loadEnv()
