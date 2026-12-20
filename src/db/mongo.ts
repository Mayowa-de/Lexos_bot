import { MongoClient, type Db } from 'mongodb'
import { env } from '../config/env.js'
import { createLogger } from '../lib/logger.js'

const log = createLogger('mongo')

let client: MongoClient | null = null
let connecting: Promise<Db> | null = null

export function isMongoEnabled(): boolean {
  return env.mongodbUri != null
}

/** Opens one shared connection on first use. A failed attempt is not cached, so the next call retries. */
export function getDb(): Promise<Db> {
  const uri = env.mongodbUri
  if (!uri) return Promise.reject(new Error('MONGODB_URI is not set.'))
  if (!connecting) {
    const next = new MongoClient(uri, { appName: 'lexos-bot', serverSelectionTimeoutMS: 15_000 })
    client = next
    connecting = next
      .connect()
      .then((connected) => {
        log.info('connected to MongoDB', { db: env.mongodbDb })
        return connected.db(env.mongodbDb)
      })
      .catch((error: unknown) => {
        if (client === next) {
          client = null
          connecting = null
        }
        void next.close().catch(() => undefined)
        throw error
      })
  }
  return connecting
}

export async function closeMongo(): Promise<void> {
  const current = client
  client = null
  connecting = null
  if (current) await current.close()
}
