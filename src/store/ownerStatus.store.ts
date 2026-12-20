import { readDoc, writeDoc } from './docStore.js'

type StatusDoc = { away: boolean }

const NAME = 'owner-status'

export async function readAway(): Promise<boolean> {
  const value = (await readDoc(NAME)) as Partial<StatusDoc> | undefined
  if (value === undefined) return false
  if (typeof value?.away !== 'boolean') {
    throw new Error('Saved owner status must look like { "away": true }.')
  }
  return value.away
}

export async function writeAway(away: boolean): Promise<void> {
  const body: StatusDoc = { away }
  await writeDoc(NAME, body)
}
