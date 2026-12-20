import { expect, test } from 'bun:test'
import { type Hex } from 'viem'
import { base64url, decodeBatch, encodeBatch, unbase64url, type Batch } from '../src/safe'
import { encodeSigs, findSigned, fileText, fixedBatchEncoding, readFile, signaturesFor } from '../src/sharing'
import { createAccess, openLink, openProof, PRIVATE, privateProofBudget, proofSlot, readAccess, sealLink, sealProof } from '../src/private'

const safe = '0x6d447e544D01a59cb0774763bf15526574CffFeD'
const b: Batch = { title: 'Private', created: 1, labels: {}, src: null, signing: 'link',
  txs: [{ chainId: 1, safe, nonce: 2, to: safe, value: '0', operation: 0, data: '0x12345678' }] }
const batch = await encodeBatch(b), sig = `0x${'11'.repeat(64)}1b` as Hex, sigs = encodeSigs(b, [{ i: 0, owner: safe, sig }])
const change = (s: string, i: number) => s.slice(0, i) + (s[i] === 'A' ? 'B' : 'A') + s.slice(i + 1)

test('pin the shorter private batch unless restoring row numbers would grow a signed link', async () => {
  // A non-final empty DEFLATE block adds five bytes without changing what the batch says.
  const longer = base64url(new Uint8Array([0, 0, 0, 255, 255, ...unbase64url(batch, 4096)]))
  expect(await decodeBatch(longer)).toEqual(b)
  const proofs = [1, 2, 3].map(() => ({ i: 0, owner: safe, sig } as const))
  const limit = (await sealLink(await createAccess(batch), batch, encodeSigs(b, proofs))).length
  const budget = (body: string) => privateProofBudget(limit, body)
  const pinned = fixedBatchEncoding(1, batch, [longer], budget)
  expect(pinned).toBe(longer)
  const signed = await sealLink(await createAccess(pinned), pinned, encodeSigs(b, proofs, budget(pinned)))
  expect(signed.length).toBeLessThan(limit)
  expect(fixedBatchEncoding(1, batch, [longer], body => privateProofBudget(limit + 20, body))).toBe(batch)
  expect(fixedBatchEncoding(1, batch, [longer], body => privateProofBudget(limit - 1, body))).toBe(batch)
})

test('the fixed batch choice agrees with checking every uniform signing round across message budgets', () => {
  for (const rows of [1, 2, 3, 7, 14, 42, 256]) {
    for (const saved of [1, 2, 3, 5, 8, 17, 26, 52, 84, 99, 2048]) {
      for (let room = -5; room <= 3072; room++) {
        const budget = (body: string) => body === 'short' ? room : room - saved
        let grows = false
        for (let n = rows; n <= 48; n += rows) {
          const indexed = 35 + 67 * n, compact = 35 + 65 * n
          const size = (left: number) => (indexed > left && compact <= left ? compact : indexed) - left
          if (size(room) > size(room - saved)) grows = true
        }
        if (fixedBatchEncoding(rows, 'short', ['long'], budget) !== (grows ? 'long' : 'short'))
          throw new Error(`Wrong encoding with ${rows} rows, ${saved} bytes saved and ${room} bytes free`)
      }
    }
  }
})

test('adding v4 never grows a future protected link over the previous v3 choice', () => {
  for (const extra of [1, 4, 22, 96, 256]) for (const saved of [1, 20, 91]) {
    const room: Record<string, number> = { v4: extra, v3: 0, baseline: -saved }
    for (let free = 0; free <= 3072; free++) {
      const budget = (s: string) => free + room[s]
      const previous = fixedBatchEncoding(1, 'v3', ['baseline'], budget)
      const next = fixedBatchEncoding(1, 'v4', ['v3', 'baseline'], budget)
      for (let n = 1; n <= 48; n++) {
        const indexed = 35 + 67 * n, compact = 35 + 65 * n
        const length = (left: number) => (indexed > left && compact <= left ? compact : indexed) - left
        if (length(budget(next)) > length(budget(previous))) throw new Error('Protected link grew')
      }
    }
  }
})

test('private links and files carry only authenticated ciphertext, including every signature', async () => {
  const lock = await createAccess(batch), receiver = await readAccess(` ${lock.code}\n`)
  const first = await sealLink(lock, batch), signed = await sealLink(receiver, batch, sigs)
  const bytes = Math.floor(sigs.length * 3 / 4)
  expect(privateProofBudget(signed.length, batch)).toBe(bytes)
  expect(privateProofBudget(signed.length - 1, batch)).toBeLessThan(bytes)
  expect(first.startsWith(PRIVATE)).toBe(true)
  expect(first).not.toBe(await sealLink(lock, batch))
  expect(await openLink(receiver, first)).toEqual({ batch })
  expect(signed).not.toContain(lock.code)
  expect(signed).not.toContain(batch)
  expect(signed).not.toContain(sigs)
  const link = `https://example.com/#${signed}`
  expect(findSigned(link)).toEqual([{ batch: signed }])
  expect(readFile(fileText(link))).toEqual({ batch: signed })
  expect(() => readFile(fileText(`${link}.${sigs}`))).toThrow()
  const opened = await openLink(lock, readFile(fileText(link)).batch)
  expect(opened).toEqual({ batch, sigs })
  expect(await decodeBatch(opened.batch)).toEqual(b)
  expect(await signaturesFor(b, opened)).toEqual([[0, sig]])
})

test('a wrong code, damaged link, altered batch, or truncated signature never gives a partial result', async () => {
  const lock = await createAccess(batch), link = await sealLink(lock, batch, sigs)
  for (const altered of [change(link, 9), change(link, 40), change(link, link.length - 3), link.slice(0, -2), link + 'A', link + '.']) {
    await expect(openLink(lock, altered)).rejects.toThrow('access code')
  }
  for (const other of [await createAccess(batch), await readAccess(change(lock.code, 6)), await readAccess(change(lock.code, 75))])
    await expect(openLink(other, link)).rejects.toThrow('access code')
  await expect(readAccess('')).rejects.toThrow('full access code')
  await expect(readAccess(link)).rejects.toThrow('full access code')
  await expect(sealLink(lock, await encodeBatch({ ...b, signing: 'onchain' }))).rejects.toThrow('batch changed')
  await expect(sealLink(lock, await encodeBatch({ ...b, txs: [{ ...b.txs[0], value: '1' }] }))).rejects.toThrow('batch changed')
})

test('local recovery slots are isolated by code, row and owner. Local proofs and links are separate', async () => {
  const lock = await createAccess(batch), other = await createAccess(batch)
  const slot = proofSlot(lock, 0, safe), proof = await sealProof(lock, 0, sig)
  expect(slot).not.toContain(safe.toLowerCase())
  expect(slot).not.toContain(lock.code)
  expect(slot).not.toBe(proofSlot(other, 0, safe))
  expect(slot).not.toBe(proofSlot(lock, 1, safe))
  expect(await openProof(lock, proof)).toEqual([0, sig])
  await expect(openProof(other, proof)).rejects.toThrow()
  await expect(openProof(lock, change(proof, 40))).rejects.toThrow()
  await expect(openLink(lock, PRIVATE + proof)).rejects.toThrow()
  const short = base64url(new Uint8Array([0]))
  expect(() => unbase64url(short.slice(0, 1) + 'B', 2)).toThrow()
})
