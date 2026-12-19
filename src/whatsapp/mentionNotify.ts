import { jidNormalizedUser, type WASocket } from '@whiskeysockets/baileys'
import { env } from '../config/env.js'
import { formatOwnerAlert, summarizeAllMention } from '../domain/mentions.js'
import { createLogger } from '../lib/logger.js'
import { toUserJid } from '../lib/phone.js'

const log = createLogger('mentions')

// The owner's JID doesn't change while the bot runs, so look it up once.
let cachedOwnerJid: string | null = null

/**
 * Finds the JID WhatsApp actually accepts for the owner, instead of guessing the format.
 * Returns null (and logs why) if the number is missing or not on WhatsApp.
 */
async function resolveOwnerJid(sock: WASocket): Promise<string | null> {
  if (cachedOwnerJid) return cachedOwnerJid

  const digits = (env.ownerPhone ?? '').replace(/\D/g, '')
  if (!digits) {
    log.error('OWNER_PHONE is empty, cannot send the @all summary')
    return null
  }

  // If the bot is linked to the owner's own number, message that account directly.
  const ownJid = sock.user?.id ? jidNormalizedUser(sock.user.id) : null
  if (ownJid && ownJid.split('@')[0] === digits) {
    cachedOwnerJid = ownJid
    return cachedOwnerJid
  }

  const results = await sock.onWhatsApp(toUserJid(digits))
  const found = results?.[0]
  if (!found?.exists) {
    log.warn('owner number is not on WhatsApp, check OWNER_PHONE', { digits })
    return null
  }

  cachedOwnerJid = found.jid
  return cachedOwnerJid
}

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

  try {
    const ownerJid = await resolveOwnerJid(sock)
    if (!ownerJid) return

    await sock.sendMessage(ownerJid, { text })
    log.info('sent @all summary to owner', { groupName: input.groupName, senderNumber: input.senderNumber })
  } catch (error: unknown) {
    // Forget the cached JID so the next @all looks it up again, and don't let a failed
    // alert break handling of the group message.
    cachedOwnerJid = null
    log.error('failed to send @all summary to owner', error)
  }
}