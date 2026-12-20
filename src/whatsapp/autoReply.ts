import type { WASocket } from '@whiskeysockets/baileys'
import { env } from '../config/env.js'
import { createLogger } from '../lib/logger.js'
import { isCoolingDown, markReplied } from '../store/replyCooldown.store.js'

const log = createLogger('auto-reply')

export async function sendAwayReply(sock: WASocket, remoteJid: string): Promise<void> {
  const windowMs = env.cooldownMinutes * 60_000
  if (isCoolingDown(remoteJid, windowMs)) {
    log.info('no away reply: this contact already got one recently (cooldown)', { remoteJid })
    return
  }

  await sock.sendMessage(remoteJid, { text: env.awayMessage })
  markReplied(remoteJid)
  log.info('sent away reply', { remoteJid })
}
