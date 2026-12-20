import { expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { encodeFunctionData, parseAbi, type Hex } from 'viem'
import { build } from '../scripts/build'
import {
  batchKey, checkedSafe, checkOperation, checkServiceTx, decodeBatch, encodeBatch, linesFromTxBuilder, normalizeSig, pack,
  packMultiSend, reviewBatch, safeTxHash, sigOwner, UnsafeTransaction, ZERO, type Batch, type Tx,
} from '../src/safe'
import { fileText, readFile } from '../src/sharing'
import { verifiedConfirmations } from '../src/service'
import { ACCOUNTS } from './sandbox'

const safe: Hex = '0x6d447e544D01a59cb0774763bf15526574CffFeD'
const target: Hex = '0x0000000000000000000000000000000000000200'
const tx: Tx = { chainId: 1, safe, nonce: 7, to: target, value: '9007199254740993', data: '0xdecafbad', operation: 0 }
const batch: Batch = { txs: [tx], signing: 'link', created: 1, title: 'Display only', labels: { [target]: 'Ignore' }, src: { source: 'Ignore' } }

test('the fingerprint covers every signed field, the transaction order and the collection method', async () => {
  const id = batchKey(batch)
  for (const changed of [
    { chainId: 10 }, { safe: target }, { nonce: 8 }, { to: safe }, { value: '9007199254740992' },
    { data: '0xdecafbab' as Hex }, { operation: 1 as const },
  ]) {
    const replacement = { ...tx, ...changed }
    expect(batchKey({ ...batch, txs: [replacement] })).not.toBe(id)
    expect(safeTxHash(replacement)).not.toBe(safeTxHash(tx))
  }
  expect(batchKey({ ...batch, signing: 'onchain' })).not.toBe(id)
  expect(batchKey({ ...batch, signing: undefined })).not.toBe(id)
  const next = { ...tx, nonce: 8 }
  expect(batchKey({ ...batch, txs: [tx, next] })).not.toEqual(batchKey({ ...batch, txs: [next, tx] }))
  const reviewed = reviewBatch(await decodeBatch(await encodeBatch(batch)))
  expect(reviewed).toEqual({ ...batch, title: '', src: null, labels: {} })
  expect(batchKey(reviewed)).toBe(id)
  expect(Object.isFrozen(reviewed)).toBe(true)
  expect(Object.isFrozen(reviewed.txs)).toBe(true)
  expect(Object.isFrozen(reviewed.txs[0])).toBe(true)
  await expect(checkedSafe({ ...tx, nonce: 8 }, safeTxHash(tx))).rejects.toBeInstanceOf(UnsafeTransaction)
})

test('one-click links and compact files open without a code, including older batches', async () => {
  const simple = { ...batch, txs: [{ ...tx, value: '0', data: '0x' as Hex, to: safe }], title: '', labels: {}, src: null }
  const encoded = await encodeBatch(simple)
  expect(encoded.length).toBeLessThan(80)
  const file = readFile(fileText(`https://example.org/#${encoded}`))
  expect(await decodeBatch(file.batch)).toEqual(simple)
  const old = { v: 2, m: 'link', created: 1, title: 'Incorrect title', src: { lines: 'unrelated' }, labels: { [target]: 'Not trusted' },
    t: [[1, safe, 7, 0]], p: [[target, tx.value, tx.data, 0]] }
  const decode = async (changes: Record<string, unknown>) => reviewBatch(await decodeBatch(await pack(JSON.stringify({ ...old, ...changes }))))
  expect(await decode({})).toEqual({ ...batch, title: '', labels: {}, src: null })
  for (const bad of [
    { m: 'unrecognized' }, { v: 1, m: 'link' }, { t: [] }, { t: [[0, safe, 1, 0]] }, { t: [[1, safe, -1, 0]] },
    { t: [[1, safe, Number.MAX_SAFE_INTEGER + 1, 0]] }, { t: [[1, safe, 0, 2]] }, { t: [[1, ZERO, 1, 0]] },
    { p: [[target, '0', '0xabc', 0]] }, { p: [[target, '0', '0x', 2]] }, { p: [[target, 1.5, '0x', 0]] },
    { p: [[target, '-1', '0x', 0]] }, { p: [[target, String(1n << 256n), '0x', 0]] }, { t: [...old.t, ...old.t] },
  ]) await expect(decode(bad)).rejects.toThrow()
  expect(() => reviewBatch({ ...batch, txs: [tx, { ...tx, value: '123' }] })).toThrow('same Safe and nonce')
})

test('only exact zero-value MultiSendCallOnly wrappers of ordinary calls are accepted', () => {
  const to = '0x40A2aCCbd92BCA938b02010E17A5b8929b49130D'
  const call = { to: target, value: 3n, data: '0x12345678' } as const
  const multi: Tx = { ...tx, to, operation: 1, value: '0', data: packMultiSend([call, call]) }
  expect(() => checkOperation(tx)).not.toThrow()
  expect(() => checkOperation(multi)).not.toThrow()
  const innerOp = 2 + 8 + 64 * 2
  const empty = encodeFunctionData({ abi: parseAbi(['function multiSend(bytes transactions)']), functionName: 'multiSend', args: ['0x'] })
  const nested = (multi.data.slice(0, innerOp) + '01' + multi.data.slice(innerOp + 2)) as Hex
  for (const bad of [
    { ...multi, data: nested }, { ...multi, to: target as Hex }, { ...multi, value: '1' },
    { ...multi, data: packMultiSend([{ ...call, to: ZERO }]) }, { ...multi, data: empty },
    { ...multi, data: `${multi.data}00` as Hex },
  ]) expect(() => checkOperation(bad)).toThrow(UnsafeTransaction)
  expect(() => reviewBatch({ ...batch, txs: [{ ...multi, data: empty }] })).toThrow('Empty multiSend')
})

test('Builder descriptions must encode the supplied bytes and service responses must hash to the requested transaction', () => {
  const [fn] = parseAbi(['function setLimit(uint256 limit, bool enabled)'])
  const data = encodeFunctionData({ abi: [fn], functionName: fn.name, args: [100n, false] })
  const builder = (changes: object) => linesFromTxBuilder({ transactions: [{ to: target, value: '0', data, contractMethod: fn,
    contractInputsValues: { limit: '100', enabled: 'false' }, ...changes }] })
  expect(builder({})).toContain(data)
  for (const bad of [
    { contractInputsValues: { limit: '101', enabled: false } }, { contractInputsValues: { limit: '100', enabled: 'no' } },
    { contractInputsValues: { limit: 'not a number', enabled: false } }, { contractInputsValues: { limit: Number.MAX_SAFE_INTEGER + 1, enabled: false } },
    { operation: 1 }, { data: '0xabc' }, { value: '-1' }, { value: '1.1' },
  ]) expect(() => builder(bad)).toThrow()
  const hash = safeTxHash(tx)
  const remote = { ...tx, nonce: String(tx.nonce), safeTxHash: hash }
  expect(() => checkServiceTx(1, hash, remote)).not.toThrow()
  for (const change of [
    { to: safe }, { safe: target }, { data: '0x' as Hex }, { nonce: '8' }, { baseGas: '1' }, { safeTxGas: '1' },
    { refundReceiver: target }, { gasToken: target }, { gasPrice: '1' }, { safeTxHash: safeTxHash({ ...tx, nonce: 8 }) },
  ]) expect(() => checkServiceTx(1, hash, { ...remote, ...change })).toThrow()
  expect(() => checkServiceTx(10, hash, remote)).toThrow()
  const zero = { ...tx, nonce: 0 }, zeroHash = safeTxHash(zero)
  expect(() => checkServiceTx(1, zeroHash, { ...zero, nonce: undefined as any, safeTxHash: zeroHash })).toThrow()
  expect(() => checkServiceTx(1, hash, { ...remote, data: [tx.data] as any })).toThrow()
})

test('service confirmation counts use distinct verified owners of the exact transaction', async () => {
  const [a, b] = ACCOUNTS, hash = safeTxHash(tx)
  const valid = { owner: a.address, signature: await a.sign({ hash }) }
  const confirmations = [
    { owner: b.address, signature: valid.signature },
    { owner: b.address, signature: await b.sign({ hash: safeTxHash({ ...tx, nonce: 9 }) }) },
    valid, valid,
  ]
  const result = await verifiedConfirmations({ ...tx, nonce: String(tx.nonce), safeTxHash: hash, trusted: true, isExecuted: false, proposedByDelegate: null, confirmations })
  expect([...result.values()]).toEqual([{ owner: a.address, sig: valid.signature }])
})

test('only correctly sized wallet signatures with a supported recovery id can enter recovery', async () => {
  const hash = safeTxHash(tx)
  for (const sig of ['0x1b', `0x${'af'.repeat(65)}1b`, `0x${'af'.repeat(64)}02`, `0x${'af'.repeat(64)}1d`] as Hex[]) {
    expect(() => normalizeSig(sig)).toThrow()
    expect(await sigOwner(hash, sig)).toBeUndefined()
  }
})

test('the bundled page permits exactly its own hashed script and loads no external scripts', async () => {
  const html = await build()
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
  expect(scripts.length).toBe(1)
  expect(scripts[0][1]).not.toContain('src=')
  const digest = createHash('sha256').update(scripts[0][2].replace(/\r\n?/g, '\n')).digest('base64')
  expect(html.indexOf('Content-Security-Policy')).toBeLessThan(html.indexOf('<script'))
  expect(html).toContain(`default-src 'none'; script-src 'sha256-${digest}'; worker-src blob:;`)
  expect(html).toContain("base-uri 'none'; form-action 'none'; object-src 'none'")
  expect(html).toContain('<meta name="referrer" content="no-referrer">')
  expect(html).not.toContain('/*HASH*/')
})
