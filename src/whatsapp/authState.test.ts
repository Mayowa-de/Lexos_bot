import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { BufferJSON, initAuthCreds } from '@whiskeysockets/baileys'

process.env.API_KEY ??= 'test-api-key'
process.env.OWNER_PHONE ??= '2348000000000'

const { authKeyId, importAuthFolder, useKeyValueAuthState } = await import('./authState.js')
type KV = import('./authState.js').AuthKeyValue

function memoryKv(): KV & { rows: Map<string, string> } {
  const rows = new Map<string, string>()
  return {
    rows,
    async get(ids) {
      return new Map(ids.filter((id) => rows.has(id)).map((id) => [id, rows.get(id)!]))
    },
    async set(entries) {
      for (const { id, value } of entries) {
        if (value == null) rows.delete(id)
        else rows.set(id, value)
      }
    },
    async clear() {
      rows.clear()
    },
  }
}

test('saves and reloads creds and signal keys, including Buffers', async () => {
  const kv = memoryKv()
  const first = await useKeyValueAuthState(kv)
  first.state.creds.me = { id: '2348000000000:1@s.whatsapp.net', name: 'Lexos' }
  await first.saveCreds()
  await first.state.keys.set({
    session: { '1234.0': Buffer.from([1, 2, 3]) },
    'pre-key': { '7': { public: Buffer.from([9]), private: Buffer.from([8]) } },
    'sender-key': { 'group@g.us::5::0': Buffer.from([4]) },
  })

  const second = await useKeyValueAuthState(kv)
  assert.equal(second.state.creds.me?.id, '2348000000000:1@s.whatsapp.net')
  assert.deepEqual(second.state.creds.noiseKey.public, first.state.creds.noiseKey.public)
  const sessions = await second.state.keys.get('session', ['1234.0', 'missing'])
  assert.deepEqual(Buffer.from(sessions['1234.0']!), Buffer.from([1, 2, 3]))
  assert.equal('missing' in sessions, false)
  const preKeys = await second.state.keys.get('pre-key', ['7'])
  assert.deepEqual(Buffer.from(preKeys['7']!.private), Buffer.from([8]))
  const senderKeys = await second.state.keys.get('sender-key', ['group@g.us::5::0'])
  assert.deepEqual(Buffer.from(senderKeys['group@g.us::5::0']!), Buffer.from([4]))

  await second.state.keys.set({ session: { '1234.0': null } })
  assert.deepEqual(await second.state.keys.get('session', ['1234.0']), {})

  await second.clear()
  assert.equal(kv.rows.size, 0)
})

test('uses the same key names as the Baileys auth folder', () => {
  assert.equal(authKeyId('sender-key', '120363@g.us::6404417003603::0'), 'sender-key-120363@g.us--6404417003603--0')
  assert.equal(authKeyId('pre-key', '10'), 'pre-key-10')
})

test('imports an existing auth folder once, and never over a saved login', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'lexos-auth-test-'))
  try {
    const creds = initAuthCreds()
    await fs.writeFile(path.join(directory, 'creds.json'), JSON.stringify(creds, BufferJSON.replacer))
    await fs.writeFile(path.join(directory, 'session-99.0.json'), JSON.stringify(Buffer.from([5]), BufferJSON.replacer))
    const kv = memoryKv()
    assert.equal(await importAuthFolder(kv, directory), 2)
    assert.equal(await importAuthFolder(kv, directory), 0)

    const loaded = await useKeyValueAuthState(kv)
    assert.equal(loaded.state.creds.registrationId, creds.registrationId)
    const sessions = await loaded.state.keys.get('session', ['99.0'])
    assert.deepEqual(Buffer.from(sessions['99.0']!), Buffer.from([5]))
    assert.equal(await importAuthFolder(memoryKv(), path.join(directory, 'missing')), 0)
  } finally {
    await fs.rm(directory, { recursive: true, force: true })
  }
})
