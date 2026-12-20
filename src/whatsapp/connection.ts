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
let stopped = false
let currentAuth: BotAuthState | null = null

/** After 440 another copy of the bot (for example the next Render deploy) took the session. Give it time before trying again. */
const REPLACED_RETRY_MS = 60_000
const MAX_RETRY_MS = 60_000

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
  return QRCode.toDataURL(latestQr)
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
    browser: Browsers.ubuntu('Lexos Bot'),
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
  latestPairingCode = null
  let pairingRequested = false

  sock.ev.on('creds.update', () => {
    saveCreds().catch((error: unknown) => log.error('could not save WhatsApp credentials', error))
  })
  sock.ev.on('connection.update', (update) => {
    if (current !== generation) return
    const { connection, lastDisconnect, qr } = update

    if (qr) {
      latestQr = qr
      status = 'waiting-for-qr'

      if(env.ownerPhone && !state.creds.registered) {
        if(!latestPairingCode && !pairingRequested) {
          pairingRequested = true 
          sock
            .requestPairingCode(env.ownerPhone.replace(/\D/g, ''))
            .then((code)=>{
              if(current !== generation) return
              latestPairingCode = code
              log.info('whatsapp pairing code requested', { code })
            })
            .catch((error: unknown)=>{
              pairingRequested = false
              if(current !== generation) return
              log.error('whatsapp pairing code request failed', error)
            })
        }
      }
      void printQr(qr)
    }

    if (connection === 'open') {
      latestQr = null
      latestPairingCode = null
      status = 'connected'
      reconnectAttempts = 0
      startMeetingReminders(sock)
      log.info('WhatsApp connected')
    }

    if (connection === 'close') {
      stopMeetingReminders()
      status = 'disconnected'
      latestQr = null
      const code = disconnectCode(lastDisconnect?.error)
      if (code === DisconnectReason.loggedOut) {
        log.error('WhatsApp logged this bot out. Clearing the saved session; open the dashboard to scan a new QR code.')
        void clearSessionAndRestart(auth)
        return
      }
      if (code === DisconnectReason.connectionReplaced) {
        log.warn('Another copy of the bot opened this WhatsApp session. Trying again in 60 seconds.')
        scheduleReconnect(REPLACED_RETRY_MS)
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
