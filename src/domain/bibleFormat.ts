export function formatNumberedVerses(verses: unknown[]): string {
  return verses.map((item) => {
    if (typeof item !== 'object' || item === null ||
        !('verse' in item) || typeof item.verse !== 'number' ||
        !('text' in item) || typeof item.text !== 'string' || !item.text.trim()) {
      throw new Error('Invalid verse text.')
    }
    return `${item.verse}. ${item.text.trim()}`
  }).join('\n\n')
}
