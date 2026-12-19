import makeWASocket, {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
  useMultiFileAuthState,
  type WASocket,
} from '@whiskeysockets/baileys'
import fs from 'node:fs/promises'
import path from 'node:path'
import pino from 'pino'
import QRCode from 'qrcode'
import { env } from '../config/env.js'
import { createLogger } from '../lib/logger.js'
import { startMeetingReminders, stopMeetingReminders } from '../services/meeting.service.js'
import { handleIncomingMessages } from './inbound.js'

const log = createLogger('whatsapp')

export type WhatsAppStatus = 'disconnected' | 'waiting-for-qr' | 'connected'

// A pairing code stops working after about a minute. WhatsApp also rate-limits how often
// codes can be requested, so these limits are shared by every socket (a reconnect loop
// can't spam requests) and a rate-limit answer pauses requests instead of raising an error.
// Both can be changed from .env while testing:
//   PAIRING_MIN_INTERVAL_SECONDS=20  (seconds between pairing code requests)
//   PAIRING_PAUSE_MINUTES=0          (minutes to pause after WhatsApp says rate-overlimit)
function numberFromEnv(name: string, fallback: number): number {
  const value = Number(process.env[name])
  return process.env[name] !== undefined && Number.isFinite(value) && value >= 0 ? value : fallback
}
const PAIRING_MIN_INTERVAL_MS = numberFromEnv('PAIRING_MIN_INTERVAL_SECONDS', 60) * 1000
const PAIRING_RATE_LIMIT_PAUSE_MS = numberFromEnv('PAIRING_PAUSE_MINUTES', 10) * 60_000

let socket: WASocket | null = null
let generation = 0
let status: WhatsAppStatus = 'disconnected'
let latestQr: string | null = null
let latestPairingCode: string | null = null
let reconnectTimer: NodeJS.Timeout | null = null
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

export async function startWhatsApp(): Promise<void> {
  stopMeetingReminders()
  const previous = socket
  const current = ++generation
  if (reconnectTimer) {
    clearTimeout(reconnectTimer)
    reconnectTimer = null
  }
  previous?.end(undefined)
  if (previous) socket = null

  const authDir = path.resolve(env.authDir)
  const { state, saveCreds } = await useMultiFileAuthState(authDir)
  const { version } = await fetchLatestBaileysVersion()
  const baileysLogger = pino({ level: 'warn' })

  const sock = makeWASocket({
    version,
    logger: baileysLogger,
    auth: {
      creds: state.creds,
      keys: makeCacheableSignalKeyStore(state.keys, baileysLogger),
    },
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
          log.warn(`WhatsApp is limiting pairing codes right now. Pausing them for ${PAIRING_RATE_LIMIT_PAUSE_MS / 60_000} minutes. The QR code still works.`)
          return
        }
        if (current !== generation) return
        log.error('whatsapp pairing code request failed', error)
      })
      .finally(() => {
        pairingInFlight = false
      })
  }

  sock.ev.on('creds.update', saveCreds)
  sock.ev.on('connection.update', (update) => {
    if (current !== generation) return
    const { connection, lastDisconnect, qr } = update

    if (qr) {
      latestQr = qr
      status = 'waiting-for-qr'
      maybeRequestPairingCode()
      // Hosted log viewers can't show a scannable QR, so only print it in a real terminal.
      if (process.stdout.isTTY) void printQr(qr)
    }

    if (connection === 'open') {
      latestQr = null
      latestPairingCode = null
      status = 'connected'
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
        log.error('WhatsApp logged this bot out. Clearing the saved session so a new QR code is shown.')
        void clearAuthDir(authDir)
          .then(() => scheduleReconnect(1_000))
          .catch((error: unknown) => log.error('could not clear auth folder', error))
        return
      }

      // 408 means the connection dropped or the QR codes ran out of time. Try again quickly.
      const delay = code === DisconnectReason.timedOut ? 1_000 : 5_000
      log.warn(`WhatsApp connection closed. Reconnecting in ${delay / 1000} seconds.`, { code })
      scheduleReconnect(delay)
    }
  })

  sock.ev.on('messages.upsert', (event) => {
    if (current !== generation) return
    void handleIncomingMessages(sock, event)
  })
}

function scheduleReconnect(delayMs = 5_000): void {
  if (reconnectTimer) return
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null
    void startWhatsApp().catch((error: unknown) => {
      log.error('reconnect failed', error)
      scheduleReconnect()
    })
  }, delayMs)
}

// Empty the folder instead of deleting it, because on Render the folder may be a mounted Disk.
async function clearAuthDir(authDir: string): Promise<void> {
  const entries = await fs.readdir(authDir).catch(() => [] as string[])
  await Promise.all(entries.map((entry) => fs.rm(path.join(authDir, entry), { recursive: true, force: true })))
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