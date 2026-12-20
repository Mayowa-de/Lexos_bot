import fs from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { env } from '../config/env.js'
import { getDb, isMongoEnabled } from '../db/mongo.js'

/**
 * Small JSON documents the bot keeps between restarts (away mode, meetings).
 * With MONGODB_URI they live in the app_state collection, so they survive a
 * Render restart; otherwise they stay in DATA_DIR/<name>.json as before.
 */
type StateDoc = { _id: string; value: unknown; updatedAt: Date }

const COLLECTION = 'app_state'

export async function readDoc(name: string): Promise<unknown | undefined> {
  if (isMongoEnabled()) {
    const db = await getDb()
    const doc = await db.collection<StateDoc>(COLLECTION).findOne({ _id: name })
    return doc ? doc.value : await readFileDoc(name, true)
  }
  return readFileDoc(name, false)
}

export async function writeDoc(name: string, value: unknown): Promise<void> {
  if (isMongoEnabled()) {
    const db = await getDb()
    await db
      .collection<StateDoc>(COLLECTION)
      .updateOne({ _id: name }, { $set: { value, updatedAt: new Date() } }, { upsert: true })
    return
  }
  const directory = path.resolve(env.dataDir)
  await fs.mkdir(directory, { recursive: true })
  const temporary = path.join(directory, `${name}-${randomUUID()}.tmp`)
  await fs.writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
  await fs.rename(temporary, path.join(directory, `${name}.json`))
}

/**
 * Reads DATA_DIR/<name>.json. When MongoDB is on but has no copy yet, the
 * local file is used once so data from before the switch is not lost; the
 * next write moves it into MongoDB.
 */
async function readFileDoc(name: string, quietIfBroken: boolean): Promise<unknown | undefined> {
  try {
    const raw = await fs.readFile(path.resolve(env.dataDir, `${name}.json`), 'utf8')
    return JSON.parse(raw) as unknown
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    if (quietIfBroken) return undefined
    throw error
  }
}
