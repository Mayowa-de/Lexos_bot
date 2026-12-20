import type { Meeting } from '../domain/meeting.js'
import { readDoc, writeDoc } from './docStore.js'

const NAME = 'meetings'

let queue: Promise<unknown> = Promise.resolve()

async function readMeetings(): Promise<Meeting[]> {
  const value = await readDoc(NAME)
  if (value === undefined) return []
  if (!Array.isArray(value)) throw new Error('Saved meetings must be an array.')
  return value as Meeting[]
}

/** Runs one read-change-write at a time so two commands cannot overwrite each other. */
export function updateMeetings<T>(
  action: (meetings: Meeting[]) => Promise<{ result: T; changed: boolean }> | { result: T; changed: boolean },
): Promise<T> {
  const operation = queue.then(async () => {
    const meetings = await readMeetings()
    const { result, changed } = await action(meetings)
    if (changed) await writeDoc(NAME, meetings)
    return result
  })
  queue = operation.catch(() => undefined)
  return operation
}
