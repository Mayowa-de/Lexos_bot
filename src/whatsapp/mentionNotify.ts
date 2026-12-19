import type { WASocket } from '@whiskeysockets/baileys'
import { env } from '../config/env.js'
import { formatOwnerAlert, summarizeAllMention } from '../domain/mentions.js'
import { createLogger } from '../lib/logger.js'
import { toUserJid } from '../lib/phone.js'

const log = createLogger('mentions')

export async function notifyOwnerOfAllMention(
  sock: WASocket,
  input: { groupName: string; senderName: string; senderNumber: string; text: string },
): Promise<void> {
  const summary = summarizeAllMention(input.text)
  const text = formatOwnerAlert({
    groupName: input.groupName,
    senderName: input.senderName,
    senderNumber: input.senderNumber,
    summary,
  })
  await sock.sendMessage(toUserJid(env.ownerPhone), { text })
  log.info('sent @all summary to owner', { groupName: input.groupName, senderNumber: input.senderNumber })
}
