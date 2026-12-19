import fs from 'node:fs/promises'
import path from 'node:path'
import { env } from '../config/env.js'

type StatusFile = { away: boolean }

function statusPath(): string {
  return path.resolve(env.dataDir, 'owner-status.json')
}

export async function readAway(): Promise<boolean> {
  try {
    const raw = await fs.readFile(statusPath(), 'utf8')
    const parsed = JSON.parse(raw) as Partial<StatusFile>
    if (typeof parsed.away !== 'boolean') {
      throw new Error('data/owner-status.json must look like { "away": true }.')
    }
    return parsed.away
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw error
  }
}

export async function writeAway(away: boolean): Promise<void> {
  const file = statusPath()
  await fs.mkdir(path.dirname(file), { recursive: true })
  const body: StatusFile = { away }
  await fs.writeFile(file, `${JSON.stringify(body, null, 2)}\n`, 'utf8')
}
