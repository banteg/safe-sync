import { expect, test } from 'bun:test'
import { deflateRawSync, inflateRawSync } from 'node:zlib'
import { bytesToHex, concat, encodeAbiParameters, hexToBytes, keccak256, pad, toHex, type Hex } from 'viem'
import { compactBatches, isArrayFrame, readCompact } from '../src/compact'
import { joinBytesArray, splitBytesArray } from '../src/linkBytes'
import { batchKey, decodeBatch, encodeBatch, encodeReviewedBatch, reviewBatch, type Tx } from '../src/safe'
import { encodeSigs, fixedBatchEncoding, MAX_MESSAGE, signedBatchUrl } from '../src/sharing'
import { privateProofBudget } from '../src/private'

const tx: Tx = {
  safe: '0x1111111111111111111111111111111111111111', to: '0x2222222222222222222222222222222222222222',
  value: '0', operation: 0, chainId: 1, nonce: 7, data: '0x',
}
const batch = (data: Hex) => reviewBatch({ txs: [{ ...tx, data }], title: '', src: null, labels: {}, created: 1_700_000_000_000, signing: 'link' })
const calldata = (items: Hex[], words = 0, selector: Hex = '0xac9650d8') => concat([selector, encodeAbiParameters(
  [...Array.from({ length: words }, () => ({ type: 'bytes32' })), { type: 'bytes[]' }],
  [...Array.from({ length: words }, (_, i) => keccak256(toHex(i))), items],
)])
const transfers = (n: number) => calldata(Array.from({ length: n }, (_, i) => concat([
  '0xa9059cbb', pad(keccak256(toHex('actor ' + i)).slice(0, 42) as Hex), toHex(10n ** 18n * BigInt(i + 1), { size: 32 }),
])))
const layout = (body: string) => inflateRawSync(Buffer.from(body, 'base64url')).subarray(0, 2).toString('hex')

test('recognition uses exact ABI bytes, independent of selector, prefix words and element lengths', async () => {
  for (let words = 0; words <= 3; words++) for (const items of [
    ['0x', '0x00', '0x01', '0x', '0xff'],
    [transfers(3), '0x12345678', transfers(2), '0x'],
    ['0x00ff', '0x0100', '0xffff', '0x0000'],
    [0, 1, 31, 32, 33, 64, 65, 255, 256, 257].map(n => bytesToHex(new Uint8Array(n).fill(n))),
  ] as Hex[][]) {
    const data = calldata(items, words, '0x01020304'), b = batch(data)
    const split = splitBytesArray(hexToBytes(data))!
    expect(split.items.map(x => bytesToHex(x))).toEqual(items)
    expect(bytesToHex(joinBytesArray(split.prefix, split.items))).toBe(data)
    const options = [...compactBatches(b)].filter(isArrayFrame)
    expect(options.length).toBe(items.every(i => i.length === items[0].length) ? 3 : 1)
    for (const bytes of options) {
      expect(readCompact(bytes)).toEqual(b)
      expect(await decodeBatch(deflateRawSync(bytes).toString('base64url'))).toEqual(b)
    }
    expect(batchKey(await decodeBatch(await encodeBatch(b)))).toBe(batchKey(b))
  }
})

test('unrepresentable arrays and noncanonical offsets or padding retain their exact calldata', async () => {
  const items: Hex[] = ['0xab', '0xcdef']
  const valid = hexToBytes(calldata(items))
  const change = (at: number) => {
    const altered = valid.slice()
    altered[at] ^= 1
    return bytesToHex(altered)
  }
  for (const data of [
    calldata([]), calldata(['0x']), calldata(items, 4), calldata(new Array<Hex>(1023).fill('0x')),
    change(4), change(35), change(36), change(67), change(68), change(99), change(131), change(132),
    change(165), change(valid.length - 1), bytesToHex(valid.slice(0, -1)), concat([bytesToHex(valid), pad('0x')]),
  ]) {
    const b = batch(data)
    expect(splitBytesArray(hexToBytes(data))).toBeUndefined()
    expect([...compactBatches(b)].some(isArrayFrame)).toBe(false)
    expect(await decodeBatch(await encodeBatch(b))).toEqual(b)
  }
})

test('array compression crosses the message threshold and preserves all earlier signing options', async () => {
  const b = batch(transfers(86))
  const { encoded, alternates } = await encodeReviewedBatch(b, undefined, MAX_MESSAGE)
  expect(layout(encoded)).toBe('049d')
  expect(encoded).toHaveLength(2523)
  expect(alternates.map(s => s.length)).toEqual([3954, 4004])
  const prefix = 'https://example.org/#'
  const proofs = [1, 2].map(i => ({ i: 0, owner: tx.safe, sig: concat([keccak256(toHex(i)), keccak256(toHex(i + 1)), '0x1b']) }))
  expect(signedBatchUrl(prefix, b, proofs, alternates[0], alternates.slice(1)).length).toBeGreaterThan(MAX_MESSAGE)
  expect(signedBatchUrl(prefix, b, proofs, encoded, alternates)).toBe(prefix + encoded + '.' + encodeSigs(b, proofs))
  for (const body of [encoded, ...alternates])
    expect(await encodeReviewedBatch(b, body, MAX_MESSAGE)).toEqual({ encoded, alternates })
})

test('the pre-array v4 candidate still wins when it saves more signature row bytes', async () => {
  const b = batch(transfers(2)), { encoded, alternates } = await encodeReviewedBatch(b, undefined, MAX_MESSAGE)
  expect([encoded, ...alternates].map(layout)).toEqual(['0485', '0481', '0301'])
  const proofs = Array.from({ length: 12 }, (_, i) => ({
    i: 0, owner: tx.safe, sig: concat([keccak256(toHex(i)), keccak256(toHex(i + 1)), '0x1b']),
  }))
  const indexed = encodeSigs(b, proofs), width = 35 + 67 * proofs.length
  const prefix = 'https://example.org/'.padEnd(MAX_MESSAGE - encoded.length - indexed.length - 2, 'x') + '#'
  expect(signedBatchUrl(prefix, b, proofs, encoded, alternates)).toBe(prefix + alternates[0] + '.' + encodeSigs(b, proofs, width - 1))
  const room = 8 + Math.ceil((width + 32 + Math.floor(encoded.length * 3 / 4)) * 4 / 3)
  const budget = (s: string) => privateProofBudget(room, s)
  expect(fixedBatchEncoding(1, encoded, alternates, budget)).toBe(alternates[0])
})
