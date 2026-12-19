const lastReplyAt = new Map<string, number>()

export function isCoolingDown(jid: string, windowMs: number, now = Date.now()): boolean {
  if (windowMs <= 0) return false
  const previous = lastReplyAt.get(jid)
  if (previous == null) return false
  return now - previous < windowMs
}

export function markReplied(jid: string, now = Date.now()): void {
  lastReplyAt.set(jid, now)
  if (lastReplyAt.size <= 500) return
  const oldest = lastReplyAt.keys().next().value
  if (oldest) lastReplyAt.delete(oldest)
}
