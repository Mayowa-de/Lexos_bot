import makeWASocket, {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
  type WASocket,
} from '@whiskeysockets/baileys'
import pino from 'pino'
import QRCode from 'qrcode'
import { env } from '../config/env.js'
import { createLogger } from '../lib/logger.js'
import { startMeetingReminders, stopMeetingReminders } from '../services/meeting.service.js'
import { loadAuthState, type BotAuthState } from './authState.js'
import { handleIncomingMessages } from './inbound.js'

const log = createLogger('whatsapp')

export type WhatsAppStatus = 'disconnected' | 'waiting-for-qr' | 'connected'

let socket: WASocket | null = null
let generation = 0
let status: WhatsAppStatus = 'disconnected'
let latestQr: string | null = null
let latestPairingCode: string | null = null
let reconnectTimer: NodeJS.Timeout | null = null
let reconnectAttempts = 0
let replacedCount = 0
let stopped = false
let currentAuth: BotAuthState | null = null

// After 440 another copy of the bot (for example the next Render deploy) took the session.
// Give it time, but stop after a few tries so two copies don't fight over the session forever.
const REPLACED_RETRY_MS = 60_000
const MAX_REPLACED_RETRIES = 3
const MAX_RETRY_MS = 60_000

// WhatsApp rate-limits pairing codes, and a code only lives about a minute. These limits are
// shared by every socket, so a reconnect loop can't spam requests. Both can be changed in .env:
//   PAIRING_MIN_INTERVAL_SECONDS=20   PAIRING_PAUSE_MINUTES=0
function numberFromEnv(name: string, fallback: number): number {
  const value = Number(process.env[name])
  return process.env[name] !== undefined && Number.isFinite(value) && value >= 0 ? value : fallback
}
const PAIRING_MIN_INTERVAL_MS = numberFromEnv('PAIRING_MIN_INTERVAL_SECONDS', 60) * 1000
const PAIRING_RATE_LIMIT_PAUSE_MS = numberFromEnv('PAIRING_PAUSE_MINUTES', 10) * 60_000
let lastPairingRequestAt = 0
let pairingBlockedUntil = 0

export function getWhatsAppStatus(): WhatsAppStatus {
  return status
}

export function getSocket(): WASocket | null {
  return socket
}

export function hasLoginQr(): boolean {
  return latestQr != null
}

export function getWhatsAppPairingCode(): string | null {
  return latestPairingCode
}

export async function loginQrDataUrl(): Promise<string | null> {
  if (!latestQr) return null
  return QRCode.toDataURL(latestQr, { margin: 2, width: 400 })
}

/** Closes the socket without logging out, so the saved session can be reused on the next start. */
export function stopWhatsApp(): void {
  stopped = true
  generation++
  stopMeetingReminders()
  if (reconnectTimer) {
    clearTimeout(reconnectTimer)
    reconnectTimer = null
  }
  socket?.end(undefined)
  socket = null
  status = 'disconnected'
}

export async function startWhatsApp(): Promise<void> {
  if (stopped) return
  stopMeetingReminders()
  const previous = socket
  const current = ++generation
  if (reconnectTimer) {
    clearTimeout(reconnectTimer)
    reconnectTimer = null
  }
  previous?.end(undefined)
  if (previous) socket = null

  const auth = await loadAuthState()
  const { state, saveCreds } = auth
  if (current !== generation) return
  currentAuth = auth
  log.info('using saved WhatsApp session storage', { storage: auth.storage, linked: Boolean(state.creds.me) })
  const { version } = await fetchLatestBaileysVersion()
  const baileysLogger = pino({ level: 'warn' })

  const sock = makeWASocket({
    version,
    logger: baileysLogger,
    auth: {
      creds: state.creds,
      keys: makeCacheableSignalKeyStore(state.keys, baileysLogger),
    },
    // Pairing codes need a real browser name. A custom name like 'Lexos Bot' can make
    // WhatsApp reject the code with "couldn't connect device".
    browser: Browsers.ubuntu('Chrome'),
    markOnlineOnConnect: false,
    generateHighQualityLinkPreview: false,
    syncFullHistory: false,
  })

  if (current !== generation) {
    sock.end(undefined)
    return
  }

  socket = sock
  status = 'disconnected'
  latestQr = null
  latestPairingCode = null

  let pairingInFlight = false

  function maybeRequestPairingCode(): void {
    if (!env.ownerPhone || state.creds.registered || pairingInFlight) return

    const now = Date.now()
    if (now < pairingBlockedUntil) return
    if (now - lastPairingRequestAt < PAIRING_MIN_INTERVAL_MS) return

    pairingInFlight = true
    lastPairingRequestAt = now
    sock
      .requestPairingCode(env.ownerPhone.replace(/\D/g, ''))
      .then((code) => {
        if (current !== generation) return
        latestPairingCode = code
        log.info('whatsapp pairing code requested', { code })
      })
      .catch((error: unknown) => {
        if (String(error).includes('rate-overlimit')) {
          pairingBlockedUntil = Date.now() + PAIRING_RATE_LIMIT_PAUSE_MS
          log.warn(
            `WhatsApp is limiting pairing codes right now. Pausing them for ${PAIRING_RATE_LIMIT_PAUSE_MS / 60_000} minutes. The QR code still works.`,
          )
          return
        }
        if (current !== generation) return
        log.error('whatsapp pairing code request failed', error)
      })
      .finally(() => {
        pairingInFlight = false
      })
  }

  sock.ev.on('creds.update', () => {
    saveCreds().catch((error: unknown) => log.error('could not save WhatsApp credentials', error))
  })

  sock.ev.on('connection.update', (update) => {
    if (current !== generation) return
    const { connection, lastDisconnect, qr } = update

    if (qr) {
      latestQr = qr
      status = 'waiting-for-qr'
      // Every new QR is a chance to refresh the pairing code if the old one is about to expire.
      maybeRequestPairingCode()
      // Hosted log viewers can't show a scannable QR, so only print it in a real terminal.
      if (process.stdout.isTTY) void printQr(qr)
    }

    if (connection === 'open') {
      latestQr = null
      latestPairingCode = null
      status = 'connected'
      reconnectAttempts = 0
      replacedCount = 0
      startMeetingReminders(sock)
      log.info('WhatsApp connected')
    }

    if (connection === 'close') {
      stopMeetingReminders()
      status = 'disconnected'
      latestQr = null
      latestPairingCode = null
      const code = disconnectCode(lastDisconnect?.error)

      if (code === DisconnectReason.loggedOut) {
        log.error('WhatsApp logged this bot out. Clearing the saved session; open the dashboard to scan a new QR code.')
        void clearSessionAndRestart(auth)
        return
      }

      if (code === DisconnectReason.connectionReplaced) {
        replacedCount++
        if (replacedCount > MAX_REPLACED_RETRIES) {
          log.error(
            'Another copy keeps taking this WhatsApp session, so this copy will not reconnect. Stop the other copy, then restart this one.',
          )
          return
        }
        log.warn(
          `Another copy of the bot opened this WhatsApp session. Trying again in 60 seconds (${replacedCount}/${MAX_REPLACED_RETRIES}).`,
        )
        scheduleReconnect(REPLACED_RETRY_MS)
        return
      }

      // Before the bot is linked, a 408 only means the QR codes ran out of time. Start a new
      // round right away, so a QR is almost always on the dashboard.
      if (code === DisconnectReason.timedOut && !state.creds.registered) {
        scheduleReconnect(1_000)
        return
      }

      const delay = Math.min(5_000 * 2 ** reconnectAttempts, MAX_RETRY_MS)
      reconnectAttempts++
      log.warn(`WhatsApp connection closed. Reconnecting in ${Math.round(delay / 1000)} seconds.`, { code })
      scheduleReconnect(delay)
    }
  })

  sock.ev.on('messages.upsert', (event) => {
    if (current !== generation) return
    void handleIncomingMessages(sock, event)
  })
}

function scheduleReconnect(delayMs: number): void {
  if (reconnectTimer || stopped) return
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null
    void startWhatsApp().catch((error: unknown) => {
      log.error('reconnect failed', error)
      scheduleReconnect(Math.min(delayMs * 2, MAX_RETRY_MS))
    })
  }, delayMs)
}

async function clearSessionAndRestart(auth: BotAuthState): Promise<void> {
  try {
    if (currentAuth === auth) await auth.clear()
  } catch (error) {
    log.error('could not clear the saved WhatsApp session', error)
  }
  scheduleReconnect(5_000)
}

async function printQr(qr: string): Promise<void> {
  const terminal = await QRCode.toString(qr, { type: 'terminal', small: true })
  console.log('\nScan this QR code in WhatsApp: Linked devices → Link a device\n')
  console.log(terminal)
}

function disconnectCode(error: unknown): number | undefined {
  if (!error || typeof error !== 'object' || !('output' in error)) return undefined
  const output = (error as { output?: { statusCode?: number } }).output
  return output?.statusCode
}
