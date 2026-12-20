import { env } from '../config/env.js'

/**
 * Phone notifications that do not depend on WhatsApp. They matter when the bot
 * is linked to the owner's own number: WhatsApp never notifies you about a
 * message your own account sent, even to yourself.
 */
export type PushAlert = { title: string; body: string }

export type PushChannel = { name: 'ntfy' | 'telegram'; send: (alert: PushAlert) => Promise<void> }

const TIMEOUT_MS = 10_000

export function configuredPushChannels(): PushChannel[] {
  const channels: PushChannel[] = []
  const { ntfyTopic, ntfyUrl, ntfyToken, telegramBotToken, telegramChatId } = env.alerts

  if (ntfyTopic) {
    channels.push({
      name: 'ntfy',
      async send(alert) {
        // JSON publishing keeps emoji and non-Latin group names intact (HTTP header titles cannot carry them).
        const headers: Record<string, string> = { 'content-type': 'application/json' }
        if (ntfyToken) headers.authorization = `Bearer ${ntfyToken}`
        const response = await fetch(ntfyUrl, {
          method: 'POST',
          headers,
          body: JSON.stringify({ topic: ntfyTopic, title: alert.title, message: alert.body, priority: 4, tags: ['loudspeaker'] }),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        })
        if (!response.ok) throw new Error(`ntfy returned HTTP ${response.status}`)
      },
    })
  }

  if (telegramBotToken && telegramChatId) {
    channels.push({
      name: 'telegram',
      async send(alert) {
        const response = await fetch(`https://api.telegram.org/bot${telegramBotToken}/sendMessage`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ chat_id: telegramChatId, text: `${alert.title}\n${alert.body}`, disable_web_page_preview: true }),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        })
        if (!response.ok) throw new Error(`Telegram returned HTTP ${response.status}`)
      },
    })
  }

  return channels
}
