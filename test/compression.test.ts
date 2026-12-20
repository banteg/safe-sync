import { expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { inflateRawSync } from 'node:zlib'
import { deflateSync } from 'fflate'
import { deflateRaw } from 'pako'
import { concat, encodeFunctionData, getAddress, keccak256, pad, parseAbi, toHex, type Address, type Hex } from 'viem'
import { base64url, batchKey, decodeBatch, encodeBatch, encodeReviewedBatch, packMultiSend, reviewBatch, safeTxHash, type Tx } from '../src/safe'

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

test('v3 compression is deterministic across calldata shapes and preserves every signed field', async () => {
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
  const links = []
  for (const [i, b] of samples.entries()) {
    const encoded = await encodeReviewedBatch(b), back = await decodeBatch(encoded)
    expect(raw(encoded)[0]).toBe(3)
    expect(encoded.length).toBeLessThanOrEqual(previous[i])
    expect(back).toEqual(b)
    expect(back.txs.map(safeTxHash)).toEqual(b.txs.map(safeTxHash))
    expect(batchKey(back)).toBe(batchKey(b))
    expect(await encodeBatch(back)).toBe(encoded)
    links.push(encoded)
  }
  // Catch changes to tie-breaking or encoder output, including ones with no length difference.
  expect(createHash('sha256').update(links.join('.')).digest('hex')).toBe('c4df242b541cae470f63156cae62c33186a27d3fcc929749c6cdb50a4d307ee1')
})

test('a shorter existing v3 encoding survives re-sharing', async () => {
  const current = await encodeBatch(transfers)
  const shorter = base64url(deflateSync(raw(current), { level: 1, mem: 0 }))
  expect(shorter.length).toBeLessThan(current.length)
  expect(await decodeBatch(shorter)).toEqual(transfers)
  expect(await encodeReviewedBatch(transfers, shorter)).toBe(shorter)
})

test('large batches keep their full size allowance and use the fixed single-pass encoder', async () => {
  const b = batch([{ ...base, data: `0x12345678${'ab'.repeat(65536)}` }])
  const encoded = await encodeReviewedBatch(b)
  expect(encoded).toBe(base64url(deflateRaw(raw(encoded), { level: 6 })))
  expect(await decodeBatch(encoded)).toEqual(b)
  expect(await encodeReviewedBatch(b, encoded)).toBe(encoded)
})
