import { expect, test } from 'bun:test'
import { deflateRawSync } from 'node:zlib'
import { concat, encodeAbiParameters, getAddress, keccak256, pad, toHex, type Address, type Hex } from 'viem'
import { compactBatches, readCompact } from '../src/compact'
import { separateOperands, restoreOperands } from '../src/operands'
import { batchKey, decodeBatch, decodeLink, packMultiSend, reviewBatch, safeTxHash, type Batch, type Tx } from '../src/safe'

const safe = '0x1111111111111111111111111111111111111111'
const multi = '0x40A2aCCbd92BCA938b02010E17A5b8929b49130D'
const base: Tx = { chainId: 1, safe, nonce: 7, to: safe, value: '0', operation: 0, data: '0x' }
const batch = (tx: Tx) => reviewBatch({ title: '', labels: {}, src: null, created: 1000, signing: 'link', txs: [tx] })
const send = (calls: Parameters<typeof packMultiSend>[0]): Tx => ({ ...base, to: multi, operation: 1, data: packMultiSend(calls) })
const call = (data: Hex, to: Address = safe, value = 0n) => ({ to, value, data })
const link = (bytes: Uint8Array) => deflateRawSync(bytes).toString('base64url')
const varied = send((['0x00ff', '0x0100', '0xabcd', '0x0000'] as Hex[]).map(data => call(data)))
const code: Tx = { ...base, data: `0x${'5b6100005b610004'.repeat(5)}61` }

test('published v4 layouts decode independently of the writer, including carry and wraparound', async () => {
  const array = concat(['0x01020304', encodeAbiParameters([{ type: 'bytes[]' }], [['0x', '0xff', '0x010203']])])
  const prefixed = concat(['0x01020304', encodeAbiParameters([{ type: 'bytes32' }, { type: 'bytes[]' }],
    [`0x${'11'.repeat(32)}`, ['0x0a00ff', '0x0a0100', '0x0a0000']])])
  const examples: [string, Tx][] = [
    ['Y2l8wc4oiAWwczCU81rOAQA', base],
    ['Y2l8wc4oiAWwC7NwsDD852BhZOBgWX0WyGYQ-emUCwA', varied],
    ['Y-l8wc4oiAWwC7OwMHOwMDCuZvjPcJbBONhNEgA', varied],
    ['Y5n5gp1REAtgF2ZhYeBgYPjPAsQMDKtC_jOeNbZYJDgXAA', varied],
    ['YznI4Mwg9YKdURALYOcIik7EhImMjKysnJy8vAKC_9ZkpgMA', code],
    ['Y2l9wc4oiAWwczAwMjGzMDMw_WdjZGLOqe9rBwA', { ...base, data: array }],
    ['Y-l9wc4oiAWwczAyMjGzYJNCBszMjFwMjAz_GRjOl29fAAA', { ...base, data: prefixed }],
    ['Y5n7gp1REAtg52BkZGJmwSaFDJiZGbgY_jMw_P_PyFAZWmYAAA', { ...base, data: prefixed }],
  ]
  for (const [encoded, tx] of examples) {
    expect(await decodeLink(encoded)).toEqual({ batch: batch(tx), legacy: false })
    expect(batchKey(await decodeBatch(encoded))).toBe(batchKey(batch(tx)))
  }
})

test('every v4 candidate preserves all fields, signing methods and hashes', async () => {
  const amount = (1n << 256n) - 1n, max = Number.MAX_SAFE_INTEGER
  const abi = (i: number) => concat(['0x12345678', pad(safe), toHex(i, { size: 32 }), toHex(1n << 248n, { size: 32 })])
  const mixed = send([call(abi(0), multi, amount), call('0x', safe, 1n), call(code.data), call(varied.data, multi)])
  // One DELEGATECALL inside the packed calls. Do not reinterpret a nested payload as another table.
  const innerDelegate: Tx = { ...mixed, data: `0x${mixed.data.slice(2, 138)}01${mixed.data.slice(140)}` }
  const noncanonical: Tx = { ...varied, data: `0x${varied.data.slice(2, -2)}01`, operation: 0 }
  const txs: Tx[] = [
    base, varied, code, mixed, innerDelegate, noncanonical,
    { ...code, nonce: max, chainId: max, value: amount.toString(), operation: 1, to: getAddress(keccak256('0x12').slice(0, 42)) },
    send([1, 255, 256, 0, 65535].map(i => call(abi(i)))),
    send(Array.from({ length: 20 }, () => call('0x'))),
  ]
  for (const tx of txs) for (const signing of [undefined, 'link', 'onchain'] as const) {
    const b: Batch = { ...batch(tx), created: max }
    if (signing) b.signing = signing
    else delete b.signing
    const candidates = [...compactBatches(b)]
    expect(candidates.length).toBeGreaterThan(0)
    expect([...compactBatches(b)]).toEqual(candidates)
    for (const bytes of candidates) {
      const decoded = await decodeBatch(link(bytes))
      expect(decoded).toEqual(b)
      expect(safeTxHash(decoded.txs[0])).toBe(safeTxHash(tx))
      expect(batchKey(decoded)).toBe(batchKey(b))
    }
  }
})

test('a single-transaction format never drops presentation, a second transaction or oversized calldata', () => {
  const b = batch(base)
  for (const patch of [
    { title: 't' }, { src: {} }, { labels: { [safe]: 'name' } }, { txs: [base, { ...base, nonce: 8 }] },
    { txs: [{ ...base, data: `0x${'00'.repeat(65536)}` as Hex }] },
  ]) expect([...compactBatches({ ...b, ...patch })]).toEqual([])
})

test('compact framing rejects a wrong version, mode, layout, checksum or incomplete data', () => {
  for (const tx of [base, code, varied]) for (const bytes of compactBatches(batch(tx))) {
    for (let i = 0; i < bytes.length; i++) {
      const changed = bytes.slice()
      changed[i] ^= 1
      expect(() => readCompact(changed)).toThrow()
      expect(() => readCompact(bytes.subarray(0, i))).toThrow()
    }
    expect(() => readCompact(Uint8Array.from([...bytes, 0]))).toThrow()
  }
  const [bytes] = compactBatches(batch(base))
  for (const flags of [0, 1, 3, 0x83, 0x94, 0x90, 0xa1, 0xc4, 0xc9]) {
    const changed = bytes.slice()
    changed[1] = flags
    expect(() => readCompact(changed)).toThrow('Unsupported')
  }
})

// Recompute the checksum so malformed fields reach the parser. Never depend on
// a checksum for lengths, allowed operations, target IDs or expansion budgets.
function frame(flags: number, ...tail: number[]) {
  const bytes = Uint8Array.from([4, flags, 0, 1, ...new Uint8Array(20).fill(17), 0, ...tail])
  return Uint8Array.from([...bytes, ...keccak256(bytes, 'bytes').subarray(0, 4)])
}

test('bytes[] expansion counts offsets, lengths and padding before restoring calldata', () => {
  const prefix = [8, 0, 1, 2, 3, 4]
  const empty = new Array(1022).fill(0)
  const largest = readCompact(frame(0x85, ...prefix, 0xfe, 7, ...empty))
  expect(largest.txs[0].data).toBe(concat(['0x01020304', encodeAbiParameters([{ type: 'bytes[]' }], [empty.map(() => '0x' as const)])]))
  for (const bytes of [
    frame(0x85, 8, 4), frame(0x85, 10, 0, 1, 2, 3, 4, 2, 0, 0),
    frame(0x85, ...prefix, 0), frame(0x85, ...prefix, 1, 0), frame(0x85, ...prefix, 2, 0),
    frame(0x85, ...prefix, 2, 0, 0, 0), frame(0x85, ...prefix, 0xff, 7, ...empty, 0),
    frame(0x85, ...prefix, 0xfe, 7, ...empty.slice(2), 2, 0, 2, 0),
    frame(0x8d, ...prefix, 0xfe, 7, 2, 3, 0, 0), frame(0x9d, ...prefix, 2, 2, 7, 0, 0),
  ]) expect(() => readCompact(bytes)).toThrow()
})

test('v4 address IDs stay fixed when the list of supported deployments changes', () => {
  const targets = Array.from({ length: 9 }, (_, i) => readCompact(frame(0x81, (i + 2) << 3, 0)).txs[0].to)
  expect(keccak256(concat(targets))).toBe('0x3532801cc4be1378b2e713ad6bc016adde99de05041805d86f78e43f8b1db8f4')
  expect(() => readCompact(frame(0x81, 11 << 3, 0))).toThrow('target')
})

test('compact parsing enforces the transaction, call and column budgets before allocating', async () => {
  const valid = frame(0x81, 8, 0)
  expect(readCompact(valid).txs[0]).toEqual({ ...base, nonce: 0 })
  const bad = [
    frame(0x81, 0xf8, 0), frame(0x81, 12, 0, 0), frame(0x81, 8, 0, 0),
    frame(0x81, 8, 0x80, 0), frame(0x81, 8, 0x81, 0x20), frame(0x81, 8, 3, 1, 2, 3, 4, 63),
    frame(0x81, 19, 0), frame(0x81, 19, 1, 19, 0), frame(0x81, 19, 0x81, 0x20),
    frame(0x89, 8, 0), frame(0x89, 19, 1, 2, 3, 8, 0), frame(0x89, 19, 2, 0),
    frame(0x89, 19, 2, 0x80, 0x80, 2), frame(0x89, 19, 2, 2, 7, 8, 0),
    frame(0x89, 19, 2, 3, 7, 8, 0, 0), frame(0x99, 19, 2, 2, 3, 72, 0),
    frame(0x89, 19, 0x82, 6, 2, 3, 8, 0),
  ]
  for (const bytes of bad) await expect(decodeBatch(link(bytes))).rejects.toThrow()
  const oversized = new Uint8Array(65536)
  oversized.set(valid)
  expect(() => readCompact(oversized)).toThrow('length')
  const zeroSafe = Uint8Array.from([4, 0x81, 0, 1, ...new Uint8Array(20), 0, 8, 0])
  await expect(decodeBatch(link(Uint8Array.from([...zeroSafe, ...keccak256(zeroSafe, 'bytes').slice(0, 4)])))).rejects.toThrow('address')
})

test('operand codes and literal escapes restore arbitrary data, including limits and incomplete instructions', () => {
  const targets = [0, 1, 207, 208, 511, 4095, 4096, 4200, 4201, 0x6161, 0x5b5b, 65535]
  for (const tail of [[], [0x61], [0x61, 0x5b]]) {
    const bytes = Uint8Array.from([...new Uint8Array(4201).fill(0x5b), ...targets.flatMap(v => [0x61, v >> 8, v]), ...tail])
    const filtered = separateOperands(bytes)!
    expect(restoreOperands(filtered)).toEqual(bytes)
    expect(() => restoreOperands(filtered.subarray(0, -1))).toThrow()
    expect(() => restoreOperands(Uint8Array.from([...filtered, 0]))).toThrow()
  }
  expect(separateOperands(new Uint8Array(65536))).toBeUndefined()
  for (const bytes of [
    [0, 0, 0, 0], [0, 4, 0, 4, 0x5b, 0x61, 1], [0, 4, 0, 0, 0x5b, 0x61, 0],
    [0, 4, 0, 0, 0x5b, 0x61, 0xff, 0, 1], [0, 4, 0, 1, 0x5b, 0x61, 1],
  ]) expect(() => restoreOperands(Uint8Array.from(bytes))).toThrow()
})
