import { formatNumberedVerses } from '../domain/bibleFormat.js'
import { env } from '../config/env.js'
import { bibleBookName, MAX_BIBLE_VERSES } from '../domain/bibleCommand.js'

type BibleApiResponse = {
  reference?: unknown
  text?: unknown
  translation_id?: unknown
  verses?: unknown
}

const cache = new Map<string, { text: string; expires: number }>()
const CACHE_TTL = 60 * 60 * 1000

export async function fetchKjvVerse(id: string, endVerse?: number): Promise<string> {
  const match = /^([A-Z0-9]{3})\.(\d{1,3})\.(\d{1,3})$/.exec(id)
  const book = match ? bibleBookName(match[1] ?? '') : undefined
  const chapter = Number(match?.[2])
  const start = Number(match?.[3])
  const end = endVerse ?? start
  if (!match || !book || chapter < 1 || start < 1 || !Number.isInteger(end) ||
      end < start || end > 999 || end - start + 1 > MAX_BIBLE_VERSES) {
    throw new Error('Invalid verse range.')
  }

  const key = `${id}-${end}`
  const cached = cache.get(key)
  if (cached && cached.expires > Date.now()) return cached.text

  const verses = end === start ? `${start}` : `${start}-${end}`
  const reference = `${book} ${chapter}:${verses}`
  const url = new URL(encodeURIComponent(reference), env.bibleApiUrl)
  url.searchParams.set('translation', env.bibleTranslation)
  const response = await fetch(url, { signal: AbortSignal.timeout(10_000) })
  if (!response.ok) throw new Error(`Bible API returned HTTP ${response.status}.`)
  const data = await response.json() as BibleApiResponse
  if (typeof data.reference !== 'string' || typeof data.text !== 'string' ||
      !data.text.trim() || data.translation_id !== 'kjv' ||
      !Array.isArray(data.verses) || data.verses.length !== end - start + 1 ||
      !data.verses.every((item: unknown, index: number) =>
        typeof item === 'object' && item !== null &&
        'verse' in item && item.verse === start + index &&
        'chapter' in item && item.chapter === chapter)) {
    throw new Error('Bible API returned an invalid or incomplete KJV passage.')
  }
  const text = `${data.reference} (KJV)\n${formatNumberedVerses(data.verses)}`
  if (cache.size >= 200) {
    const oldest = cache.keys().next().value
    if (oldest) cache.delete(oldest)
  }
  cache.set(key, { text, expires: Date.now() + CACHE_TTL })
  return text
}
