import { isJidBroadcast, isJidGroup, isJidStatusBroadcast, type WAMessage, type WASocket } from '@whiskeysockets/baileys'
import { env } from '../config/env.js'
import { formatMeetingTime } from '../domain/meeting.js'
import { isAllMention } from '../domain/mentions.js'
import { getMentionedJids, getMessageText, isRecentMessage } from '../domain/messageText.js'
import { jidUser } from '../lib/phone.js'
import { createLogger } from '../lib/logger.js'
import { getAvailability } from '../services/availability.service.js'
import { handleMeetingCommands } from './meetingCommands.js'
import { handleBibleCommand } from './bibleReply.js'
import { sendAwayReply } from './autoReply.js'
import { getGroupInfo } from './groups.js'
import { notifyOwnerOfAllMention } from './mentionNotify.js'

const log = createLogger('inbound')
const MAX_MESSAGE_AGE_SECONDS = 120
const seenIds = new Set<string>()

export async function handleIncomingMessages(
  sock: WASocket,
  event: { messages: WAMessage[]; type: string },
): Promise<void> {
  // 'notify' is a live message. 'append' includes messages WhatsApp queued while the bot was offline
  // (Baileys marks those offline), plus copies of our own sends, which handleMessage skips.
  if (event.type !== 'notify' && event.type !== 'append') return
  const live = event.type === 'notify'

  for (const message of event.messages) {
    try {
      await handleMessage(sock, message, live)
    } catch (error) {
      log.error('failed to handle a message', error)
    }
  }
}

async function handleMessage(sock: WASocket, message: WAMessage, live: boolean): Promise<void> {
  const id = message.key.id
  const remoteJid = message.key.remoteJid
  if (!id || !remoteJid) return
  if (!message.message) {
    // WhatsApp delivered something the bot could not decrypt. Without this line the message vanishes silently.
    if (!isJidStatusBroadcast(remoteJid) && !isJidBroadcast(remoteJid)) {
      log.warn('ignored a message with no readable content (usually a decryption failure)', {
        remoteJid,
        fromMe: message.key.fromMe,
      })
    }
    return
  }
  if (message.key.fromMe && !live) return
  if (!remember(id)) return
  if (isJidStatusBroadcast(remoteJid) || isJidBroadcast(remoteJid)) return

  if (!live || !isRecentMessage(message.messageTimestamp, MAX_MESSAGE_AGE_SECONDS)) {
    // Messages WhatsApp hands over after the bot was offline (e.g. Render waking up) get no replies,
    // but an @all inside them is still worth telling the owner about.
    if (!message.key.fromMe && isJidGroup(remoteJid) &&
        isRecentMessage(message.messageTimestamp, env.mentionMaxAgeMinutes * 60)) {
      await handleGroupMention(sock, message, remoteJid, !isRecentMessage(message.messageTimestamp, MAX_MESSAGE_AGE_SECONDS))
    }
    if (isPrivateChat(remoteJid) && !message.key.fromMe) {
      log.info('no away reply: the message was delivered late or while the bot was offline', { remoteJid, live })
    }
    return
  }

  if ((isJidGroup(remoteJid) || isPrivateChat(remoteJid)) && await handleMeetingCommands(sock, remoteJid, getMessageText(message.message))) return
  if (message.key.fromMe) return

  if ((isJidGroup(remoteJid) || isPrivateChat(remoteJid)) && await handleBibleCommand(sock, remoteJid, getMessageText(message.message))) return

  if (isJidGroup(remoteJid)) {
    await handleGroupMention(sock, message, remoteJid)
    return
  }

  if (!isPrivateChat(remoteJid)) return

  const availability = await getAvailability()
  if (availability.available) {
    log.info('no away reply: owner counts as available (away mode is off and it is inside business hours)', { remoteJid })
    return
  }

  log.info('owner is unavailable', { remoteJid, reason: availability.reason })
  await sendAwayReply(sock, remoteJid)
}

async function handleGroupMention(sock: WASocket, message: WAMessage, groupJid: string, late = false): Promise<void> {
  const text = getMessageText(message.message)
  const mentionedJids = getMentionedJids(message.message)
  const group = await getGroupInfo(sock, groupJid)
  const matched = isAllMention({
    text,
    mentionedJids,
    participantJids: group.participantJids,
    groupJid,
  })
  if (!matched) return

  const sender = describeSender(message)
  const sentAt = messageTimeMs(message)
  log.info('matched @all', { groupJid, sender: sender.number, late })
  await notifyOwnerOfAllMention(sock, {
    groupName: group.name,
    senderName: sender.name,
    senderNumber: sender.number,
    text,
    ...(late && sentAt ? { sentAtLabel: `${formatMeetingTime(sentAt, env.businessHours.timezone)} (delivered late)` } : {}),
  })
}

function describeSender(message: WAMessage): { name: string; number: string } {
  const key = message.key as WAMessage['key'] & { participantAlt?: string | null; remoteJidAlt?: string | null }
  const candidates = [key.participantAlt, key.remoteJidAlt, key.participant, key.remoteJid]
  const phoneJid = candidates.find((jid) => Boolean(jid?.endsWith('@s.whatsapp.net')))
  const number = jidUser(phoneJid || key.participant || key.remoteJid)
  const name = message.pushName?.trim() || number || 'Someone'
  return { name, number }
}

function messageTimeMs(message: WAMessage): number | null {
  const raw = message.messageTimestamp
  if (raw == null) return null
  const seconds = typeof raw === 'number' ? raw : Number(raw.toString())
  return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : null
}

function isPrivateChat(jid: string): boolean {
  return jid.endsWith('@s.whatsapp.net') || jid.endsWith('@lid')
}

function remember(id: string): boolean {
  if (seenIds.has(id)) return false
  seenIds.add(id)
  if (seenIds.size > 500) {
    const oldest = seenIds.values().next().value
    if (oldest) seenIds.delete(oldest)
  }
  return true
}
