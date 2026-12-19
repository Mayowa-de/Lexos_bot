import { extractMessageContent, type WAMessage } from '@whiskeysockets/baileys'

type Content = NonNullable<ReturnType<typeof extractMessageContent>>

export function getMessageText(message: WAMessage['message']): string {
  const content = extractMessageContent(message)
  if (!content) return ''
  return readText(content)
}

export function getMentionedJids(message: WAMessage['message']): string[] {
  const content = extractMessageContent(message)
  if (!content) return []
  const mentioned = [
    content.extendedTextMessage?.contextInfo?.mentionedJid,
    content.imageMessage?.contextInfo?.mentionedJid,
    content.videoMessage?.contextInfo?.mentionedJid,
    content.documentMessage?.contextInfo?.mentionedJid,
  ]
  return [...new Set(mentioned.flatMap((jids) => jids ?? []))]
}

export function isRecentMessage(
  timestamp: WAMessage['messageTimestamp'],
  maxAgeSeconds: number,
  nowMs = Date.now(),
): boolean {
  if (timestamp == null) return true
  const seconds = timestampToSeconds(timestamp)
  if (!Number.isFinite(seconds)) return true
  return nowMs / 1000 - seconds <= maxAgeSeconds
}

function readText(content: Content): string {
  return (
    content.conversation ||
    content.extendedTextMessage?.text ||
    content.imageMessage?.caption ||
    content.videoMessage?.caption ||
    content.documentMessage?.caption ||
    ''
  )
}

function timestampToSeconds(timestamp: NonNullable<WAMessage['messageTimestamp']>): number {
  if (typeof timestamp === 'number') return timestamp
  if (typeof timestamp === 'object' && timestamp !== null && 'toNumber' in timestamp) {
    return timestamp.toNumber()
  }
  return Number(timestamp)
}
