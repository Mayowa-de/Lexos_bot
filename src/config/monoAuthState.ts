import {
  BufferJSON,
  initAuthCreds,
  proto,
  type AuthenticationCreds,
  type AuthenticationState,
  type SignalDataTypeMap,
} from '@whiskeysockets/baileys'
import { MongoClient, type Collection } from 'mongodb'

type AuthDoc = { _id: string; session: string; value: string }

let client: MongoClient | null = null

async function getCollection(uri: string): Promise<Collection<AuthDoc>> {
  if (!client) {
    client = new MongoClient(uri)
    await client.connect()
  }
  // Uses the database named in the connection string, for example ...mongodb.net/lexos
  return client.db().collection<AuthDoc>('whatsapp_auth')
}

/**
 * Same job as Baileys' useMultiFileAuthState, but the session is saved in MongoDB instead of
 * files, so it survives restarts and redeploys on hosts without a persistent disk.
 *
 * `session` separates sessions that share one database (for example 'prod' and 'dev').
 */
export async function useMongoAuthState(
  uri: string,
  session = process.env.WA_SESSION_NAME || 'lexos',
): Promise<{
  state: AuthenticationState
  saveCreds: () => Promise<void>
  clear: () => Promise<void>
}> {
  const col = await getCollection(uri)
  const id = (name: string) => `${session}:${name}`

  const read = async (name: string): Promise<any> => {
    const doc = await col.findOne({ _id: id(name) })
    return doc ? JSON.parse(doc.value, BufferJSON.reviver) : null
  }

  const write = async (name: string, data: unknown): Promise<void> => {
    await col.replaceOne(
      { _id: id(name) },
      { _id: id(name), session, value: JSON.stringify(data, BufferJSON.replacer) },
      { upsert: true },
    )
  }

  const remove = async (name: string): Promise<void> => {
    await col.deleteOne({ _id: id(name) })
  }

  const creds: AuthenticationCreds = (await read('creds')) ?? initAuthCreds()

  return {
    state: {
      creds,
      keys: {
        get: async <T extends keyof SignalDataTypeMap>(type: T, ids: string[]) => {
          const data: { [key: string]: SignalDataTypeMap[T] } = {}
          await Promise.all(
            ids.map(async (keyId) => {
              let value = await read(`${type}-${keyId}`)
              if (type === 'app-state-sync-key' && value) {
                value = proto.Message.AppStateSyncKeyData.fromObject(value)
              }
              data[keyId] = value
            }),
          )
          return data
        },
        set: async (data) => {
          const tasks: Promise<void>[] = []
          for (const category of Object.keys(data) as Array<keyof SignalDataTypeMap>) {
            const items = data[category] as Record<string, unknown>
            for (const keyId of Object.keys(items)) {
              const value = items[keyId]
              const name = `${category}-${keyId}`
              tasks.push(value ? write(name, value) : remove(name))
            }
          }
          await Promise.all(tasks)
        },
      },
    },
    saveCreds: () => write('creds', creds),
    clear: async () => {
      await col.deleteMany({ session })
    },
  }
}