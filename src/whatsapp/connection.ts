import makeWASocket, {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
  useMultiFileAuthState,
  type WASocket,
} from '@whiskeysockets/baileys'
import path from 'node:path'
import pino from 'pino'
import QRCode from 'qrcode'
import { env } from '../config/env.js'
import { createLogger } from '../lib/logger.js'
import { startMeetingReminders, stopMeetingReminders } from '../services/meeting.service.js'
import { handleIncomingMessages } from './inbound.js'

const log = createLogger('whatsapp')

export type WhatsAppStatus = 'disconnected' | 'waiting-for-qr' | 'connected'

let socket: WASocket | null = null
let generation = 0
let status: WhatsAppStatus = 'disconnected'
let latestQr: string | null = null
let latestPairingCode: string | null = null
let reconnectTimer: NodeJS.Timeout | null = null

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

  sock.ev.on('creds.update', saveCreds)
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
      startMeetingReminders(sock)
      log.info('WhatsApp connected')
    }

    if (connection === 'close') {
      stopMeetingReminders()
      status = 'disconnected'
      latestQr = null
      const code = disconnectCode(lastDisconnect?.error)
      if (code === DisconnectReason.loggedOut) {
        log.error('WhatsApp logged this bot out. Delete the auth folder and start again to show a new QR code.')
        return
      }
      log.warn('WhatsApp connection closed. Reconnecting in 5 seconds.', { code })
      scheduleReconnect()
    }
  })

  sock.ev.on('messages.upsert', (event) => {
    if (current !== generation) return
    void handleIncomingMessages(sock, event)
  })


}

function scheduleReconnect(): void {
  if (reconnectTimer) return
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null
    void startWhatsApp().catch((error: unknown) => {
      log.error('reconnect failed', error)
      scheduleReconnect()
    })
  }, 5_000)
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
