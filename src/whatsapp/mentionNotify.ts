import { jidNormalizedUser, type WASocket } from '@whiskeysockets/baileys'
import { env } from '../config/env.js'
import { formatOwnerAlert, summarizeAllMention } from '../domain/mentions.js'
import { createLogger } from '../lib/logger.js'
import { jidUser, toUserJid } from '../lib/phone.js'
import { configuredPushChannels, type PushChannel } from '../services/pushAlert.service.js'

const log = createLogger('mentions')
let warnedAboutSelfChat = false

export type AllMentionAlert = {
  groupName: string
  senderName: string
  senderNumber: string
  text: string
  sentAtLabel?: string
}

/**
 * Sends the @all summary to every configured place: ntfy, Telegram, and a
 * WhatsApp number. The WhatsApp copy is skipped when it would only go to the
 * bot's own chat and a push channel exists, because WhatsApp does not
 * notify you about messages from your own account.
 */
export async function notifyOwnerOfAllMention(
  sock: WASocket,
  input: AllMentionAlert,
  pushChannels: PushChannel[] = configuredPushChannels(),
): Promise<string[]> {
  const summary = summarizeAllMention(input.text)
  const text = formatOwnerAlert({
    groupName: input.groupName,
    senderName: input.senderName,
    senderNumber: input.senderNumber,
    summary,
    ...(input.sentAtLabel ? { sentAtLabel: input.sentAtLabel } : {}),
  })

  const target = env.alerts.whatsappPhone
  const selfChat = isLinkedNumber(sock, target)
  const deliveries: { name: string; run: () => Promise<unknown> }[] = pushChannels.map((channel) => ({
    name: channel.name,
    run: () => channel.send({ title: `@all in ${input.groupName}`, body: text.split('\n').slice(1).join('\n') }),
  }))
  if (!selfChat || deliveries.length === 0) {
    deliveries.push({
      name: 'whatsapp',
      run: async () => sock.sendMessage(await resolveAlertJid(sock, target, selfChat), { text }),
    })
  }
  if (selfChat && deliveries.length === 1 && !warnedAboutSelfChat) {
    warnedAboutSelfChat = true
    log.warn(
      'ALERT_PHONE is the number the bot is linked to, so @all summaries land in your own "Message yourself" chat ' +
        'and your phone will not ring. Set NTFY_TOPIC, TELEGRAM_BOT_TOKEN/TELEGRAM_CHAT_ID, or a different ALERT_PHONE.',
    )
  }

  const results = await Promise.allSettled(deliveries.map((delivery) => delivery.run()))
  const delivered: string[] = []
  results.forEach((result, index) => {
    const name = deliveries[index]!.name
    if (result.status === 'fulfilled') delivered.push(name)
    else log.error(`could not send @all summary via ${name}`, result.reason)
  })
  if (delivered.length === 0) throw new Error('No @all alert channel accepted the summary.')
  log.info('sent @all summary to owner', { groupName: input.groupName, senderNumber: input.senderNumber, via: delivered })
  return delivered
}

function isLinkedNumber(sock: WASocket, phone: string): boolean {
  const linked = jidUser(sock.user?.id)
  return linked !== '' && linked === phone
}

/**
 * Asks WhatsApp which JID to use instead of guessing number@s.whatsapp.net. A wrong guess makes
 * WhatsApp answer bad-request while the bot fetches encryption keys. Messages to the bot's own
 * number go straight to its own JID.
 */
async function resolveAlertJid(sock: WASocket, phone: string, selfChat: boolean): Promise<string> {
  if (selfChat && sock.user?.id) return jidNormalizedUser(sock.user.id)
  const fallback = toUserJid(phone)
  try {
    const found = typeof sock.onWhatsApp === 'function' ? (await sock.onWhatsApp(fallback))?.[0] : undefined
    return found?.exists ? found.jid : fallback
  } catch (error) {
    log.warn('could not look up the alert number, using the plain phone JID', error instanceof Error ? error.message : error)
    return fallback
  }
}
