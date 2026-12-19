import fs from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { env } from '../config/env.js'
import type { Meeting } from '../domain/meeting.js'

let queue: Promise<unknown> = Promise.resolve()

async function readMeetings(): Promise<Meeting[]> {
  try {
    const raw = await fs.readFile(path.resolve(env.dataDir, 'meetings.json'), 'utf8')
    const value: unknown = JSON.parse(raw)
    if (!Array.isArray(value)) throw new Error('meetings.json must contain an array.')
    return value as Meeting[]
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
}

export function updateMeetings<T>(
  action: (meetings: Meeting[]) => Promise<{ result: T; changed: boolean }> | { result: T; changed: boolean },
): Promise<T> {
  const operation = queue.then(async () => {
    const meetings = await readMeetings()
    const { result, changed } = await action(meetings)
    if (changed) {
      const directory = path.resolve(env.dataDir)
      await fs.mkdir(directory, { recursive: true })
      const temporary = path.join(directory, 'meetings-' + randomUUID() + '.tmp')
      await fs.writeFile(temporary, JSON.stringify(meetings, null, 2) + '\n', 'utf8')
      await fs.rename(temporary, path.join(directory, 'meetings.json'))
    }
    return result
  })
  queue = operation.catch(() => undefined)
  return operation
}
