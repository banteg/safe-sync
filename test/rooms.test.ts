import { expect, test } from 'bun:test'
import { type Address } from 'viem'
import { base64url, encodeBatch, safeTxHash, type Batch, type Tx } from '../src/safe'
import { checkRoomId, roomId } from '../src/rooms'
import { ACCOUNTS } from './sandbox'

const [alice, bob, other] = ACCOUNTS
const tx: Tx = { safe: other.address, to: alice.address, value: '10', operation: 0, data: '0x', chainId: 1, nonce: 42 }
const batch: Batch = { txs: [tx, { ...tx, chainId: 10 }], title: '', labels: {}, src: null, created: 1, signing: 'link' }

test('a canonical 22-character room ID pins the exact compressed batch and salt', async () => {
  const encoded = await encodeBatch(batch)
  const salt = base64url(new Uint8Array(32))
  const id = roomId(salt, encoded)
  checkRoomId(id)
  expect(('https://safe-sync.wavey.info/#r/' + id).length).toBe(54)
  expect(roomId(base64url(new Uint8Array(32).fill(1)), encoded)).not.toBe(id)
  expect(roomId(salt, await encodeBatch({ ...batch, txs: [tx] }))).not.toBe(id)
  for (const bad of [id + 'A', id.slice(1), id.slice(0, -1) + 'B', '../foo']) expect(() => checkRoomId(bad)).toThrow()
  expect(() => roomId(salt.slice(1), encoded)).toThrow()
})

// Exercise real Workerd storage and RPC serialization, with synthetic signatures only.
const port = process.env.ROOMS_PORT
test.skipIf(!port)('room admission, concurrent uploads, retries and incremental reads', async () => {
  const api = (action: string, body: object) => fetch('http://127.0.0.1:' + port + '/api/rooms/' + action, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
  const owners: Address[][] = [[alice.address, bob.address], [bob.address]]
  const encoded = await encodeBatch(batch)
  const create = async () => {
    const result = await api('create', { batch: encoded, owners })
    expect(result.status).toBe(200)
    const { salt } = await result.json()
    return roomId(salt, encoded)
  }
  const id = await create()
  expect(await create()).not.toBe(id)
  const res = await api('open', { id })
  expect(res.headers.get('cache-control')).toBe('no-store')
  const data = await res.json()
  expect(roomId(data.salt, data.batch)).toBe(id)
  expect(data.expires - Date.now()).toBeCloseTo(7 * 86400000, -4)
  expect((await api('open', { id: 'A'.repeat(22) })).status).toBe(404)
  expect((await api('create', { batch: encoded, owners: owners.slice(1) })).status).toBe(400)
  expect((await api('create', { batch: await encodeBatch({ ...batch, signing: undefined }), owners })).status).toBe(400)
  const sign = (row: number, sig: string) => api('sign', { id, row, sig })
  const read = async (since: number) => (await (await api('read', { id, since })).json()).proofs
  const proof = (account: typeof alice, row: number) => account.sign!({ hash: safeTxHash(batch.txs[row]) })
  const a = await proof(alice, 0), b = await proof(bob, 0), c = await proof(bob, 1)
  expect((await sign(0, await proof(other, 0))).status).toBe(403)
  expect((await sign(1, await proof(alice, 1))).status).toBe(403)
  expect((await sign(1, b)).status).toBe(403)
  expect((await sign(0, '0x' + '00'.repeat(65))).status).toBe(403)
  expect((await sign(-1, a)).status).toBe(400)
  expect(await read(0)).toEqual([])
  for (const r of await Promise.all([sign(0, a), sign(0, b), sign(0, a)])) expect(r.status).toBe(200)
  expect((await read(0)).sort()).toEqual([[0, a], [0, b]].sort())
  expect((await sign(1, c)).status).toBe(200)
  expect(await read(2)).toEqual([[1, c]])
  expect(await read(3)).toEqual([])
})
