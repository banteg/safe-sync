import { expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { inflateRawSync } from 'node:zlib'
import { deflateSync } from 'fflate'
import { deflateRaw } from 'pako'
import { concat, encodeFunctionData, getAddress, keccak256, pad, parseAbi, toHex, type Address, type Hex } from 'viem'
import { base64url, batchKey, decodeBatch, encodeBatch, encodeReviewedBatch, packMultiSend, reviewBatch, SAFE_ABI, safeTxHash, type Tx } from '../src/safe'
import { encodeSigs, MAX_MESSAGE, signedBatchUrl, signaturesFor } from '../src/sharing'

const address = (i: number) => getAddress(keccak256(toHex('test account ' + i)).slice(0, 42))
const safe = address(1), token = address(2), multi = '0x40A2aCCbd92BCA938b02010E17A5b8929b49130D'
const base: Tx = { chainId: 1, safe, nonce: 7, to: token, operation: 0, value: '0', data: '0x' }
const batch = (txs: Tx[]) => reviewBatch({ created: 1_797_000_000_000, title: '', src: null, labels: {}, signing: 'link', txs })
const transfer = (to: Address, n: number) => concat(['0xa9059cbb', pad(to), toHex(n, { size: 32 })]).toLowerCase() as Hex
const call = (data: Hex, to: Address = token) => ({ to, data, value: 0n })
const send = (calls: ReturnType<typeof call>[]): Tx => ({ ...base, to: multi, data: packMultiSend(calls), operation: 1 })
const blob = (i: number) => keccak256(toHex('test bytes ' + i))
const aligned = concat(['0x12345678', ...Array.from({ length: 60 }, (_, i) => blob(i))])
const transfers = batch([send(Array.from({ length: 72 }, (_, i) => call(transfer(address(i + 3), i + 1))))])
const raw = (s: string) => inflateRawSync(Buffer.from(s, 'base64url'))

test('both versions are deterministic across calldata shapes and preserve every signed field', async () => {
  // A deployment built from a local test fixture. No contract code belongs in the app's compressor.
  const contracts = await Bun.file(new URL('./fixtures/safe-contracts.json', import.meta.url)).json()
  const code = contracts['0xa6B71E26C5e0845f74c812102Ca7114b6a896AB2'] as Hex
  const deploy = encodeFunctionData({ abi: parseAbi(['function deploy(bytes code, bytes32 salt)']), args: [code, blob(100)] })
  const samples = [
    batch([{ ...base, to: safe, value: '1000000000000000000' }]),
    batch([{ ...base, data: transfer(safe, 1) }]),
    batch([{ ...base, data: aligned }]),
    batch([send([call(transfer(safe, 1)), call(deploy, address(5)), call('0x', safe)])]),
    transfers,
    batch([send(Array.from({ length: 32 }, (_, i) => call(transfer(address(i + 3), i + 1), safe)))]),
    batch(Array.from({ length: 14 }, (_, i) => ({ ...base, chainId: i + 1, safe: address(i + 3), data: transfer(address(i + 3), 1) }))),
    batch([{ ...base, data: concat(['0x11', safe, safe, '0x22', safe]).toLowerCase() as Hex }]),
  ]
  // Batch characters with the original shared/word layout and zlib level 6, without host or signatures.
  const previous = [71, 98, 2731, 2352, 2438, 1184, 496, 99]
  const links = [], v3 = []
  for (const [i, b] of samples.entries()) {
    const older = await encodeBatch(b, 3)
    expect(raw(older)[0]).toBe(3)
    expect(await decodeBatch(older)).toEqual(b)
    expect(older.length).toBeLessThanOrEqual(previous[i])
    v3.push(older)
    const { encoded, alternates } = await encodeReviewedBatch(b, undefined, 4096), back = await decodeBatch(encoded)
    expect(raw(encoded)[0]).toBe(i === 6 ? 3 : 4)
    expect(encoded.length).toBeLessThanOrEqual(older.length)
    if (encoded.length < previous[i]) {
      expect(alternates.at(-1)).toHaveLength(previous[i])
      expect(alternates).toContain(older)
      for (const alternate of alternates) expect(await decodeBatch(alternate)).toEqual(b)
      for (const original of [encoded, ...alternates])
        expect(await encodeReviewedBatch(b, original, 4096)).toEqual({ encoded, alternates })
    } else expect(alternates).toEqual([])
    expect(back).toEqual(b)
    expect(back.txs.map(safeTxHash)).toEqual(b.txs.map(safeTxHash))
    expect(batchKey(back)).toBe(batchKey(b))
    expect(await encodeBatch(back)).toBe(encoded)
    links.push(encoded)
  }
  // Catch changes to tie-breaking or encoder output, including ones with no length difference.
  expect(createHash('sha256').update(v3.join('.')).digest('hex')).toBe('c4df242b541cae470f63156cae62c33186a27d3fcc929749c6cdb50a4d307ee1')
  expect(createHash('sha256').update(links.join('.')).digest('hex')).toBe('7e8924295689c3c08dd2bfb00e94f0f0d5d57a18ae38656cb5e50b8ffebbd40c')
})

test('a shorter existing v3 encoding survives re-sharing', async () => {
  const acrossChains = batch([1, 2, 3].map(chainId => ({ ...transfers.txs[0], chainId })))
  const current = await encodeBatch(acrossChains)
  const shorter = base64url(deflateSync(raw(current), { level: 1, mem: 0 }))
  expect(shorter.length).toBeLessThan(current.length)
  expect(await decodeBatch(shorter)).toEqual(acrossChains)
  expect((await encodeReviewedBatch(acrossChains, shorter)).encoded).toBe(shorter)
})

test('a fresh batch and every re-share use the shorter complete URL at the signature format boundary', async () => {
  const tx = send(Array.from({ length: 100 }, (_, i) => call(encodeFunctionData({
    abi: SAFE_ABI, functionName: 'changeThreshold', args: [BigInt(i % 9 + 1)],
  }), safe)))
  const b = batch(Array.from({ length: 14 }, (_, i) => ({ ...tx, chainId: i + 1 })))
  const { encoded, alternates } = await encodeReviewedBatch(b, undefined, MAX_MESSAGE)
  const [alternate] = alternates
  // Mock signature bytes suffice for measuring both envelopes. Browser tests use 42 actual signatures.
  const proofs = b.txs.flatMap((_, i) => [7, 8, 9].map(n => ({ i, owner: address(n), sig: concat([blob(i), blob(n), '0x1b']) })))
  const indexed = encodeSigs(b, proofs), compact = encodeSigs(b, proofs, 35 + 65 * proofs.length)
  const prefix = 'https://example.org/'.padEnd(MAX_MESSAGE - encoded.length - indexed.length - 2, 'x') + '#'
  expect(prefix + encoded + '.' + indexed).toHaveLength(MAX_MESSAGE)
  const expected = prefix + alternate + '.' + compact
  expect(expected.length).toBeLessThan(MAX_MESSAGE)
  expect(await signaturesFor(b, { batch: alternate, sigs: compact })).toEqual(await signaturesFor(b, { batch: encoded, sigs: indexed }))
  for (const original of [undefined, encoded, alternate]) {
    const choices = await encodeReviewedBatch(b, original, MAX_MESSAGE)
    expect(choices).toEqual({ encoded, alternates })
    expect(signedBatchUrl(prefix, b, proofs, choices.encoded, choices.alternates)).toBe(expected)
    expect(signedBatchUrl(prefix, b, [], choices.encoded, choices.alternates)).toBe(prefix + encoded)
  }
})

test('v4, v3 and the older baseline can each make the shortest signed URL', async () => {
  const b = batch([{ ...base, data: transfer(safe, 1) }])
  const { encoded, alternates } = await encodeReviewedBatch(b, undefined, MAX_MESSAGE)
  const bodies = [encoded, ...alternates]
  expect(bodies.map(s => raw(s)[0])).toEqual([4, 3, 3])
  const proofs = Array.from({ length: 12 }, (_, i) => ({ i: 0, owner: address(i), sig: concat([blob(i), blob(i + 1), '0x1b']) }))
  const indexed = encodeSigs(b, proofs)
  const winners = new Set<string>()
  for (let free = -40; free <= 10; free++) {
    const prefix = 'https://example.org/'.padEnd(MAX_MESSAGE - encoded.length - indexed.length - free - 2, 'x') + '#'
    const expected = bodies.map(body => {
      const budget = Math.floor((MAX_MESSAGE - prefix.length - body.length - 1) * 3 / 4)
      return prefix + body + '.' + encodeSigs(b, proofs, budget)
    }).sort((a, b) => a.length - b.length)[0]
    const actual = signedBatchUrl(prefix, b, proofs, encoded, alternates)
    expect(actual).toBe(expected)
    winners.add(actual.slice(prefix.length).split('.')[0])
  }
  expect(winners.size).toBe(3)
})

test('large batches keep their full size allowance and use the fixed single-pass encoder', async () => {
  const b = batch([{ ...base, data: `0x12345678${'ab'.repeat(65536)}` }])
  const { encoded, alternates } = await encodeReviewedBatch(b, undefined, 4096)
  expect(alternates).toEqual([])
  expect(encoded).toBe(base64url(deflateRaw(raw(encoded), { level: 6 })))
  expect(await decodeBatch(encoded)).toEqual(b)
  expect((await encodeReviewedBatch(b, encoded)).encoded).toBe(encoded)
})
