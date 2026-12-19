const bookEntries = [
  [
    "Genesis",
    "GEN"
  ],
  [
    "Exodus",
    "EXO"
  ],
  [
    "Leviticus",
    "LEV"
  ],
  [
    "Numbers",
    "NUM"
  ],
  [
    "Deuteronomy",
    "DEU"
  ],
  [
    "Joshua",
    "JOS"
  ],
  [
    "Judges",
    "JDG"
  ],
  [
    "Ruth",
    "RUT"
  ],
  [
    "1 Samuel",
    "1SA"
  ],
  [
    "2 Samuel",
    "2SA"
  ],
  [
    "1 Kings",
    "1KI"
  ],
  [
    "2 Kings",
    "2KI"
  ],
  [
    "1 Chronicles",
    "1CH"
  ],
  [
    "2 Chronicles",
    "2CH"
  ],
  [
    "Ezra",
    "EZR"
  ],
  [
    "Nehemiah",
    "NEH"
  ],
  [
    "Esther",
    "EST"
  ],
  [
    "Job",
    "JOB"
  ],
  [
    "Psalms",
    "PSA"
  ],
  [
    "Proverbs",
    "PRO"
  ],
  [
    "Ecclesiastes",
    "ECC"
  ],
  [
    "Song of Solomon",
    "SNG"
  ],
  [
    "Isaiah",
    "ISA"
  ],
  [
    "Jeremiah",
    "JER"
  ],
  [
    "Lamentations",
    "LAM"
  ],
  [
    "Ezekiel",
    "EZK"
  ],
  [
    "Daniel",
    "DAN"
  ],
  [
    "Hosea",
    "HOS"
  ],
  [
    "Joel",
    "JOL"
  ],
  [
    "Amos",
    "AMO"
  ],
  [
    "Obadiah",
    "OBA"
  ],
  [
    "Jonah",
    "JON"
  ],
  [
    "Micah",
    "MIC"
  ],
  [
    "Nahum",
    "NAM"
  ],
  [
    "Habakkuk",
    "HAB"
  ],
  [
    "Zephaniah",
    "ZEP"
  ],
  [
    "Haggai",
    "HAG"
  ],
  [
    "Zechariah",
    "ZEC"
  ],
  [
    "Malachi",
    "MAL"
  ],
  [
    "Matthew",
    "MAT"
  ],
  [
    "Mark",
    "MRK"
  ],
  [
    "Luke",
    "LUK"
  ],
  [
    "John",
    "JHN"
  ],
  [
    "Acts",
    "ACT"
  ],
  [
    "Romans",
    "ROM"
  ],
  [
    "1 Corinthians",
    "1CO"
  ],
  [
    "2 Corinthians",
    "2CO"
  ],
  [
    "Galatians",
    "GAL"
  ],
  [
    "Ephesians",
    "EPH"
  ],
  [
    "Philippians",
    "PHP"
  ],
  [
    "Colossians",
    "COL"
  ],
  [
    "1 Thessalonians",
    "1TH"
  ],
  [
    "2 Thessalonians",
    "2TH"
  ],
  [
    "1 Timothy",
    "1TI"
  ],
  [
    "2 Timothy",
    "2TI"
  ],
  [
    "Titus",
    "TIT"
  ],
  [
    "Philemon",
    "PHM"
  ],
  [
    "Hebrews",
    "HEB"
  ],
  [
    "James",
    "JAS"
  ],
  [
    "1 Peter",
    "1PE"
  ],
  [
    "2 Peter",
    "2PE"
  ],
  [
    "1 John",
    "1JN"
  ],
  [
    "2 John",
    "2JN"
  ],
  [
    "3 John",
    "3JN"
  ],
  [
    "Jude",
    "JUD"
  ],
  [
    "Revelation",
    "REV"
  ]
] as const

const bookIds = new Map<string, string>()
for (const [name, id] of bookEntries) {
  bookIds.set(name.toLowerCase(), id)
  bookIds.set(id.toLowerCase(), id)
}
bookIds.set('psalm', 'PSA')
bookIds.set('song of songs', 'SNG')

export const MAX_BIBLE_VERSES = 20

export type BibleCommand = { kind: 'verse'; id: string; endVerse?: number } | { kind: 'help' }

export function parseBibleCommand(text: string): BibleCommand | null {
  const command = /^\s*[!@]bible(?:\s+|$)([\s\S]*)$/i.exec(text)
  if (!command) return null
  const ref = /^(.+?)\s+(\d{1,3}):(\d{1,3})(?:\s*[-–]\s*(\d{1,3}))?$/.exec(command[1]?.trim() ?? '')
  if (!ref) return { kind: 'help' }
  const book = bookIds.get((ref[1] ?? '').replace(/\s+/g, ' ').toLowerCase())
  const chapter = Number(ref[2])
  const verse = Number(ref[3])
  const end = ref[4] == null ? verse : Number(ref[4])
  if (!book || chapter < 1 || verse < 1 || end < verse || end - verse + 1 > MAX_BIBLE_VERSES) {
    return { kind: 'help' }
  }
  const id = `${book}.${chapter}.${verse}`
  return end === verse ? { kind: 'verse', id } : { kind: 'verse', id, endVerse: end }
}

export function bibleBookName(id: string): string | undefined {
  return bookEntries.find(([, bookId]) => bookId === id)?.[0]
}
