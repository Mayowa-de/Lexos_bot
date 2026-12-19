import type { WASocket } from '@whiskeysockets/baileys'
import { parseBibleCommand } from '../domain/bibleCommand.js'
import { fetchKjvVerse } from '../services/bible.service.js'
import { createLogger } from '../lib/logger.js'

const log = createLogger('bible')

export async function handleBibleCommand(sock: WASocket, chat: string, text: string): Promise<boolean> {
  const command = parseBibleCommand(text)
  if (!command) return false
  if (command.kind === 'help') {
    await sock.sendMessage(chat, { text: 'Use !bible John 3:16 or !bible John 3:16-19 for KJV verses. @bible also works. Up to 20 verses per request.' })
    return true
  }
  let reply: string
  try {
    reply = await fetchKjvVerse(command.id, command.endVerse)
  } catch {
    log.warn('Bible verse lookup failed')
    reply = 'Sorry, I could not retrieve that verse right now. Please check the reference or try again later.'
  }
  await sock.sendMessage(chat, { text: reply })
  return true
}
