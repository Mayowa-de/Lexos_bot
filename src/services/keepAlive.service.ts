import { env } from '../config/env.js'
import { createLogger } from '../lib/logger.js'

const log = createLogger('keep-alive')
let timer: NodeJS.Timeout | null = null

/**
 * Render's free plan spins a web service down after 15 minutes without an
 * incoming HTTP request. The WhatsApp socket is outgoing, so it does not count,
 * and a sleeping bot misses @all messages. Requesting our own public /health
 * URL goes through Render's edge and counts as incoming traffic.
 */
export function startKeepAlive(): void {
  const base = env.keepAliveUrl
  if (!base || env.keepAliveMinutes === 0 || timer) return
  const url = `${base}/health`
  const ping = async () => {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(20_000) })
      if (!response.ok) log.warn('keep-alive ping got a bad response', { status: response.status })
      else log.debug('keep-alive ping ok')
    } catch (error) {
      log.warn('keep-alive ping failed', error instanceof Error ? error.message : error)
    }
  }
  timer = setInterval(() => void ping(), env.keepAliveMinutes * 60_000)
  log.info('keep-alive is on', { url, everyMinutes: env.keepAliveMinutes })
}

export function stopKeepAlive(): void {
  if (timer) clearInterval(timer)
  timer = null
}
