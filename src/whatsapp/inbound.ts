import { isJidBroadcast, isJidGroup, isJidStatusBroadcast, type WAMessage, type WASocket } from '@whiskeysockets/baileys'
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
  if (event.type !== 'notify') return

  for (const message of event.messages) {
    try {
      await handleMessage(sock, message)
    } catch (error) {
      log.error('failed to handle a message', error)
    }
  }
}

async function handleMessage(sock: WASocket, message: WAMessage): Promise<void> {
  const id = message.key.id
  const remoteJid = message.key.remoteJid
  if (!id || !remoteJid || !message.message) return
  if (!remember(id)) return
  if (!isRecentMessage(message.messageTimestamp, MAX_MESSAGE_AGE_SECONDS)) return
  if (isJidStatusBroadcast(remoteJid) || isJidBroadcast(remoteJid)) return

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
    log.debug('owner is available, no away reply', { remoteJid })
    return
  }

  log.info('owner is unavailable', { remoteJid, reason: availability.reason })
  await sendAwayReply(sock, remoteJid)
}

async function handleGroupMention(sock: WASocket, message: WAMessage, groupJid: string): Promise<void> {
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
  log.info('matched @all', { groupJid, sender: sender.number })
  await notifyOwnerOfAllMention(sock, {
    groupName: group.name,
    senderName: sender.name,
    senderNumber: sender.number,
    text,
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
