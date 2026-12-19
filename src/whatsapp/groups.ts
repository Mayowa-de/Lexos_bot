import type { WASocket } from '@whiskeysockets/baileys'
import { createLogger } from '../lib/logger.js'

const log = createLogger('groups')
const CACHE_MS = 10 * 60 * 1000

type GroupInfo = {
  at: number
  name: string
  participantJids: string[]
}

const cache = new Map<string, GroupInfo>()

export async function getGroupInfo(sock: WASocket, groupJid: string): Promise<Omit<GroupInfo, 'at'>> {
  const cached = cache.get(groupJid)
  if (cached && Date.now() - cached.at < CACHE_MS) {
    return { name: cached.name, participantJids: cached.participantJids }
  }

  try {
    const metadata = await sock.groupMetadata(groupJid)
    const info: GroupInfo = {
      at: Date.now(),
      name: metadata.subject || groupJid,
      participantJids: metadata.participants.map((participant) => participant.id),
    }
    cache.set(groupJid, info)
    return { name: info.name, participantJids: info.participantJids }
  } catch (error) {
    log.warn('could not load group details; @all text matching still works', { groupJid, error })
    return { name: groupJid, participantJids: [] }
  }
}
