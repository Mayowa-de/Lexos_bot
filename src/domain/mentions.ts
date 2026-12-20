const ALL_TOKEN = /@(all|everyone)\b/i
const PHONE_MENTION = /@\d{6,}/g
const DEFAULT_SUMMARY_LENGTH = 500

export function isAllMention(input: {
  text: string
  mentionedJids: string[]
  participantJids: string[]
  groupJid: string
}): boolean {
  if (ALL_TOKEN.test(input.text)) return true

  const groupUser = input.groupJid.split('@')[0]
  if (input.mentionedJids.some((jid) => jid === input.groupJid || jid.split('@')[0] === 'all' || jid.split('@')[0] === groupUser)) {
    return true
  }

  const participants = new Set(input.participantJids.map(userPart).filter(Boolean))
  if (participants.size < 2) return false

  const mentioned = new Set(input.mentionedJids.map(userPart).filter((user) => participants.has(user)))
  return mentioned.size >= participants.size - 1
}

/** Keeps the human text of an @all message and shortens it when it is long. */
export function summarizeAllMention(text: string, maxLength = DEFAULT_SUMMARY_LENGTH): string {
  const cleaned = text
    .replace(new RegExp(ALL_TOKEN.source, 'gi'), '')
    .replace(PHONE_MENTION, '')
    .replace(/\s+/g, ' ')
    .trim()

  if (!cleaned) return 'The message only contained the @all mention.'
  if (cleaned.length <= maxLength) return cleaned
  return `${cleaned.slice(0, maxLength - 1).trimEnd()}…`
}

export function formatOwnerAlert(input: {
  groupName: string
  senderName: string
  senderNumber: string
  summary: string
  /** Shown when the alert is late, for example after the bot was offline. */
  sentAtLabel?: string
}): string {
  return [
    '@all in a group',
    `Group: ${input.groupName}`,
    `From: ${input.senderName} (${input.senderNumber || 'unknown number'})`,
    ...(input.sentAtLabel ? [`Sent: ${input.sentAtLabel}`] : []),
    `Summary: ${input.summary}`,
  ].join('\n')
}

function userPart(jid: string): string {
  return jid.split('@')[0]?.split(':')[0] ?? ''
}
