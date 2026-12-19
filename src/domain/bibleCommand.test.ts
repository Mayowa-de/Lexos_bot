import { formatNumberedVerses } from './bibleFormat.js'
import assert from 'node:assert/strict'
import test from 'node:test'
import { parseBibleCommand } from './bibleCommand.js'

test('parses Bible tags and canonical book IDs', () => {
  assert.deepEqual(parseBibleCommand('!bible John 3:16'), { kind: 'verse', id: 'JHN.3.16' })
  assert.deepEqual(parseBibleCommand('@Bible 1 Corinthians 13:4'), { kind: 'verse', id: '1CO.13.4' })
  assert.deepEqual(parseBibleCommand('!bible Psalm 23:1'), { kind: 'verse', id: 'PSA.23.1' })
  assert.deepEqual(parseBibleCommand('!bible GEN 1:1'), { kind: 'verse', id: 'GEN.1.1' })
})

test('ignores ordinary messages and handles invalid references', () => {
  assert.equal(parseBibleCommand('Hello @bible John 3:16'), null)
  assert.equal(parseBibleCommand('!bibles John 3:16'), null)
  assert.deepEqual(parseBibleCommand('!bible'), { kind: 'help' })
  assert.deepEqual(parseBibleCommand('!bible Unknown 3:16'), { kind: 'help' })
  assert.deepEqual(parseBibleCommand('!bible John 0:1'), { kind: 'help' })
})

test('parses same-chapter verse ranges and rejects invalid ranges', () => {
  assert.deepEqual(parseBibleCommand('!bible John 3:16-19'), { kind: 'verse', id: 'JHN.3.16', endVerse: 19 })
  assert.deepEqual(parseBibleCommand('@bible Psalm 23:1–4'), { kind: 'verse', id: 'PSA.23.1', endVerse: 4 })
  assert.deepEqual(parseBibleCommand('!bible John 3:16-16'), { kind: 'verse', id: 'JHN.3.16' })
  assert.deepEqual(parseBibleCommand('!bible John 3:19-16'), { kind: 'help' })
  assert.deepEqual(parseBibleCommand('!bible John 3:1-21'), { kind: 'help' })
  assert.deepEqual(parseBibleCommand('!bible John 3:16-0'), { kind: 'help' })
})

test('formats each verse on its own numbered line', () => {
  assert.equal(formatNumberedVerses([
    { verse: 16, text: ' First verse. ' },
    { verse: 17, text: 'Second verse.' },
  ]), '16. First verse.\n\n17. Second verse.')
  assert.throws(() => formatNumberedVerses([{ verse: 16 }]))
})
