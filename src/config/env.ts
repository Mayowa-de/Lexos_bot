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
  /** MongoDB connection string. When set, the WhatsApp session and app data live in MongoDB instead of local folders. */
  mongodbUri: string | null
  mongodbDb: string
  /** How old an @all message may be and still produce an alert, e.g. one that arrived while the service was asleep. */
  mentionMaxAgeMinutes: number
  alerts: {
    /** WhatsApp number for @all alerts. Defaults to OWNER_PHONE. */
    whatsappPhone: string
    ntfyUrl: string
    ntfyTopic: string | null
    ntfyToken: string | null
    telegramBotToken: string | null
    telegramChatId: string | null
  }
  /** Public URL the bot pings so a free Render service does not spin down. */
  keepAliveUrl: string | null
  keepAliveMinutes: number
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

function readOptional(name: string): string | null {
  return process.env[name]?.trim() || null
}

function readPhone(name: string, fallback?: string): string {
  const phone = read(name, fallback).replace(/\D/g, '')
  if (phone.length < 8) {
    throw new Error(`${name} must include the country code and be digits only.`)
  }
  return phone
}

function readUrl(name: string, value: string | null): string | null {
  if (!value) return null
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('bad protocol')
    return url.toString().replace(/\/+$/, '')
  } catch {
    throw new Error(`${name} must be a full http(s) URL.`)
  }
}

function readMongoUri(): string | null {
  const value = readOptional('MONGODB_URI')
  if (value && !/^mongodb(\+srv)?:\/\//.test(value)) {
    throw new Error('MONGODB_URI must start with mongodb:// or mongodb+srv://.')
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

  const ownerPhone = readPhone('OWNER_PHONE')
  const telegramBotToken = readOptional('TELEGRAM_BOT_TOKEN')
  const telegramChatId = readOptional('TELEGRAM_CHAT_ID')
  if (Boolean(telegramBotToken) !== Boolean(telegramChatId)) {
    throw new Error('Set both TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID, or neither.')
  }
  const ntfyTopic = readOptional('NTFY_TOPIC')
  if (ntfyTopic && !/^[\w-]{1,64}$/.test(ntfyTopic)) {
    throw new Error('NTFY_TOPIC may only use letters, numbers, - and _ (up to 64 characters).')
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
    mongodbUri: readMongoUri(),
    mongodbDb: read('MONGODB_DB', 'lexos_bot'),
    mentionMaxAgeMinutes: readInt('MENTION_MAX_AGE_MINUTES', 360, 2, 10_080),
    alerts: {
      whatsappPhone: readPhone('ALERT_PHONE', ownerPhone),
      ntfyUrl: readUrl('NTFY_URL', read('NTFY_URL', 'https://ntfy.sh')) ?? 'https://ntfy.sh',
      ntfyTopic,
      ntfyToken: readOptional('NTFY_TOKEN'),
      telegramBotToken,
      telegramChatId,
    },
    // Render sets RENDER_EXTERNAL_URL on every web service, so keep-alive works there without extra setup.
    keepAliveUrl: readUrl('KEEP_ALIVE_URL', readOptional('KEEP_ALIVE_URL') ?? readOptional('RENDER_EXTERNAL_URL')),
    keepAliveMinutes: readInt('KEEP_ALIVE_MINUTES', 10, 0, 14),
  }
}

export const env = loadEnv()
