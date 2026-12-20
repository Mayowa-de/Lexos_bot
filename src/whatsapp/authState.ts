import fs from 'node:fs/promises'
import path from 'node:path'
import {
  BufferJSON,
  initAuthCreds,
  proto,
  useMultiFileAuthState,
  type AuthenticationCreds,
  type AuthenticationState,
  type SignalDataTypeMap,
} from '@whiskeysockets/baileys'
import { env } from '../config/env.js'
import { getDb, isMongoEnabled } from '../db/mongo.js'
import { createLogger } from '../lib/logger.js'

const log = createLogger('auth')

export type BotAuthState = {
  state: AuthenticationState
  saveCreds: () => Promise<void>
  /** Deletes the saved login, so the next start shows a new QR code. */
  clear: () => Promise<void>
  storage: 'mongodb' | 'files'
}

/** The few operations the session store needs. MongoDB implements it in production; tests use a Map. */
export type AuthKeyValue = {
  get(ids: string[]): Promise<Map<string, string>>
  set(entries: { id: string; value: string | null }[]): Promise<void>
  clear(): Promise<void>
}

const CREDS_ID = 'creds'

/** Same naming as Baileys' auth folder (creds.json, pre-key-1.json, ...), so a folder can be imported as is. */
export function authKeyId(type: string, id: string): string {
  return `${type}-${id}`.replace(/\//g, '__').replace(/:/g, '-')
}

export async function loadAuthState(): Promise<BotAuthState> {
  const authDir = path.resolve(env.authDir)
  if (!isMongoEnabled()) {
    const { state, saveCreds } = await useMultiFileAuthState(authDir)
    return {
      state,
      saveCreds,
      clear: () => fs.rm(authDir, { recursive: true, force: true }),
      storage: 'files',
    }
  }

  const kv = await mongoKeyValue()
  await importAuthFolder(kv, authDir)
  return { ...(await useKeyValueAuthState(kv)), storage: 'mongodb' }
}

export async function useKeyValueAuthState(kv: AuthKeyValue): Promise<Omit<BotAuthState, 'storage'>> {
  const saved = (await kv.get([CREDS_ID])).get(CREDS_ID)
  const creds: AuthenticationCreds = saved ? (JSON.parse(saved, BufferJSON.reviver) as AuthenticationCreds) : initAuthCreds()

  // Writes are applied in the order Baileys makes them, so a later key update never loses to an earlier one.
  let writes: Promise<unknown> = Promise.resolve()
  const write = (entries: { id: string; value: string | null }[]): Promise<void> => {
    const next = writes.then(() => kv.set(entries))
    writes = next.catch(() => undefined)
    return next
  }

  const state: AuthenticationState = {
    creds,
    keys: {
      get: async <T extends keyof SignalDataTypeMap>(type: T, ids: string[]) => {
        await writes
        const rows = await kv.get(ids.map((id) => authKeyId(type, id)))
        const data: { [id: string]: SignalDataTypeMap[T] } = {}
        for (const id of ids) {
          const raw = rows.get(authKeyId(type, id))
          if (!raw) continue
          let value: unknown = JSON.parse(raw, BufferJSON.reviver)
          if (type === 'app-state-sync-key') {
            value = proto.Message.AppStateSyncKeyData.fromObject(value as object)
          }
          data[id] = value as SignalDataTypeMap[T]
        }
        return data
      },
      set: async (data) => {
        const entries: { id: string; value: string | null }[] = []
        for (const type of Object.keys(data) as (keyof SignalDataTypeMap)[]) {
          const values = data[type] ?? {}
          for (const id of Object.keys(values)) {
            const value = values[id]
            entries.push({ id: authKeyId(type, id), value: value ? JSON.stringify(value, BufferJSON.replacer) : null })
          }
        }
        if (entries.length) await write(entries)
      },
    },
  }

  return {
    state,
    saveCreds: () => write([{ id: CREDS_ID, value: JSON.stringify(creds, BufferJSON.replacer) }]),
    clear: async () => {
      await writes
      await kv.clear()
    },
  }
}

/**
 * One-time move from the local auth folder into MongoDB. Runs only when
 * MongoDB has no login yet and the folder has one, so you can link the bot
 * on your computer and then deploy without scanning the QR code again.
 */
export async function importAuthFolder(kv: AuthKeyValue, authDir: string): Promise<number> {
  if ((await kv.get([CREDS_ID])).has(CREDS_ID)) return 0
  let names: string[]
  try {
    names = (await fs.readdir(authDir)).filter((name) => name.endsWith('.json'))
  } catch {
    return 0
  }
  if (!names.includes(`${CREDS_ID}.json`)) return 0

  const entries: { id: string; value: string }[] = []
  for (const name of names) {
    const value = await fs.readFile(path.join(authDir, name), 'utf8')
    JSON.parse(value)
    entries.push({ id: name.slice(0, -'.json'.length), value })
  }
  // creds last, so a half-finished import is retried on the next start.
  entries.sort((a, b) => Number(a.id === CREDS_ID) - Number(b.id === CREDS_ID))
  for (let start = 0; start < entries.length; start += 500) {
    await kv.set(entries.slice(start, start + 500))
  }
  log.info('imported the WhatsApp login from the auth folder into MongoDB', { files: entries.length })
  return entries.length
}

type AuthDoc = { _id: string; value: string; updatedAt: Date }

async function mongoKeyValue(): Promise<AuthKeyValue> {
  const db = await getDb()
  const collection = db.collection<AuthDoc>('whatsapp_auth')
  return {
    async get(ids) {
      const rows = new Map<string, string>()
      if (!ids.length) return rows
      for await (const doc of collection.find({ _id: { $in: ids } })) rows.set(doc._id, doc.value)
      return rows
    },
    async set(entries) {
      if (!entries.length) return
      const updatedAt = new Date()
      await collection.bulkWrite(
        entries.map(({ id, value }) =>
          value == null
            ? { deleteOne: { filter: { _id: id } } }
            : { updateOne: { filter: { _id: id }, update: { $set: { value, updatedAt } }, upsert: true } },
        ),
        { ordered: true },
      )
    },
    async clear() {
      await collection.deleteMany({})
    },
  }
}
