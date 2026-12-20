// Shared binary primitives for v3 and v4 batches. Decode within the caller's budget, including
// every byte of padding that gets added back to calldata.
import { bytesToHex, hexToBigInt, hexToBytes, toHex, type Hex } from 'viem'

export const MAX_TXS = 256, MAX_CALLS = 4096
export const COMPACT_LIMIT = 0xffff, MAX_PREFIX_WORDS = 3
export function checkCount(n: number) {
  if (!n || n > MAX_TXS) throw new Error(`A batch needs 1 to ${MAX_TXS} transactions`)
}

export type Writer = ReturnType<typeof writer>
export type Reader = ReturnType<typeof reader>
export function writer() {
  const out: number[] = []
  const w = {
    u8: (n: number) => void out.push(n),
    int: (n: number) => {
      if (!Number.isSafeInteger(n) || n < 0) throw new Error('Bad number')
      do { const low = n % 128; n = Math.floor(n / 128); out.push(n ? low | 128 : low) } while (n)
    },
    bytes: (b: Uint8Array) => { for (const x of b) out.push(x) },
    text: (s: string) => { const b = new TextEncoder().encode(s); w.int(b.length); w.bytes(b) },
    /** A uint256 as its length and its bytes, without leading zeros. */
    num: (v: bigint) => {
      const h = v.toString(16), b = v ? hexToBytes(`0x${h.length % 2 ? '0' : ''}${h}`) : new Uint8Array()
      if (v < 0n || b.length > 32) throw new Error('Bad number')
      out.push(b.length); w.bytes(b)
    },
    done: () => Uint8Array.from(out),
  }
  return w
}
export function reader(b: Uint8Array) {
  let at = 0
  const take = (n: number) => {
    if (!Number.isSafeInteger(n) || n < 0 || n > b.length - at) throw new Error('Cut off')
    return b.subarray(at, (at += n))
  }
  const r = {
    take, u8: () => take(1)[0],
    int: () => {
      for (let v = 0, unit = 1, i = 0; i < 8; i++, unit *= 128) {
        const x = take(1)[0]
        v += (x & 127) * unit
        if (x < 128) { if (!Number.isSafeInteger(v) || (i && !x)) break; return v }
      }
      throw new Error('Bad number')
    },
    text: () => new TextDecoder('utf-8', { fatal: true }).decode(take(r.int())),
    num: () => { const n = take(1)[0]; if (n > 32 || (n && !b[at])) throw new Error('Bad number'); return big(take(n)) },
    end: () => at === b.length,
  }
  return r
}
export const hex = (b: Uint8Array & { toHex?: () => string }): Hex => b.toHex ? `0x${b.toHex()}` : bytesToHex(b)
const big = (b: Uint8Array) => (b.length ? hexToBigInt(hex(b)) : 0n)
const word = (v: bigint) => hexToBytes(toHex(v, { size: 32 }))
export const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i])
/** Room left for calldata being rebuilt: checked before anything that size is made. */
export type Room = { left: number }
export const spend = (room: Room, n: number) => { if (!((room.left -= n) >= 0)) throw new Error('Too long') }

export function putData(w: Writer, d: Uint8Array, raw: boolean) {
  const words = (d.length - 4) / 32
  if (raw || words < 1 || !Number.isInteger(words)) { w.int(d.length * 2); return w.bytes(d) }
  w.int(words * 2 + 1); w.bytes(d.subarray(0, 4))
  for (let i = 4; i < d.length; i += 32) {
    const x = d.subarray(i, i + 32)
    let lead = 0, trail = 0
    while (lead < 32 && !x[lead]) lead++
    while (trail < 32 - lead && !x[31 - trail]) trail++
    if (trail > lead) { w.u8(0x40 | trail); w.bytes(x.subarray(0, 32 - trail)) } else { w.u8(lead); w.bytes(x.subarray(lead)) }
  }
}
export function getData(r: Reader, room: Room): Uint8Array {
  const head = r.int(), n = Math.floor(head / 2)
  if (head % 2 === 0) { spend(room, n); return r.take(n) }
  spend(room, 4 + 32 * n)
  const d = new Uint8Array(4 + 32 * n)
  d.set(r.take(4))
  for (let i = 4; i < d.length; i += 32) {
    const c = r.u8()
    if (c <= 32) d.set(r.take(32 - c), i + c)
    else if (c > 0x40 && c < 0x60) d.set(r.take(32 - (c & 31)), i)
    else throw new Error('Bad calldata')
  }
  return d
}

export type Inner = { op: number; to: Uint8Array; value: bigint; data: Uint8Array }
const MULTISEND = [0x8d, 0x80, 0xff, 0x0a] // multiSend(bytes)
/** multiSend(bytes) calldata as its calls, only when these are exactly the bytes those calls encode to. */
export function splitMultiSend(d: Uint8Array): Inner[] | undefined {
  if (d.length < 68 || MULTISEND.some((x, i) => d[i] !== x) || big(d.subarray(4, 36)) !== 32n) return
  const len = big(d.subarray(36, 68))
  if (len > BigInt(d.length)) return
  const n = Number(len), packed = d.subarray(68, 68 + n), calls: Inner[] = []
  if (d.length !== 68 + Math.ceil(n / 32) * 32 || d.subarray(68 + n).some(x => x)) return
  for (let i = 0; i < n;) {
    if (calls.length >= MAX_CALLS) throw new Error('Too many calls in this batch')
    if (n - i < 85) return
    const size = big(packed.subarray(i + 53, i + 85))
    if (packed[i] > 1 || size > BigInt(n - i - 85)) return
    calls.push({ op: packed[i], to: packed.subarray(i + 1, i + 21), value: big(packed.subarray(i + 21, i + 53)), data: packed.subarray(i + 85, i + 85 + Number(size)) })
    i += 85 + Number(size)
  }
  return calls
}
export function joinMultiSend(calls: Inner[]): Uint8Array {
  const n = calls.reduce((sum, c) => sum + 85 + c.data.length, 0), d = new Uint8Array(68 + Math.ceil(n / 32) * 32)
  d.set(MULTISEND); d[35] = 32; d.set(word(BigInt(n)), 36)
  let i = 68
  for (const c of calls) {
    d[i] = c.op; d.set(c.to, i + 1); d.set(word(c.value), i + 21); d.set(word(BigInt(c.data.length)), i + 53); d.set(c.data, i + 85)
    i += 85 + c.data.length
  }
  return d
}

// An ABI bytes[] after a selector and up to three opaque words. Offsets within
// the array are relative to the first element offset, just after the count.
export const paddedSize = (n: number) => Math.ceil(n / 32) * 32
export function joinBytesArray(prefix: Uint8Array, items: Uint8Array[]): Uint8Array {
  const size = items.reduce((total, item) => total + 64 + paddedSize(item.length), prefix.length + 64)
  if (size > COMPACT_LIMIT) throw new Error('Too long')
  const data = new Uint8Array(size), view = new DataView(data.buffer)
  // Every offset, count and length fits in the final two bytes of its ABI word.
  const put = (at: number, n: number) => view.setUint16(at + 30, n)
  data.set(prefix)
  put(prefix.length, prefix.length - 4 + 32)
  put(prefix.length + 32, items.length)
  const start = prefix.length + 64
  let at = start + 32 * items.length
  for (const [i, item] of items.entries()) {
    put(start + 32 * i, at - start)
    put(at, item.length)
    data.set(item, at + 32)
    at += 32 + paddedSize(item.length)
  }
  return data
}

/** Match the layout itself, independent of selector or target. Accept only
 * contiguous elements that re-encode exactly, including all padding. */
export function splitBytesArray(data: Uint8Array) {
  if (data.length > COMPACT_LIMIT || data.length < 196 || data.length % 32 !== 4) return
  const view = new DataView(data.buffer, data.byteOffset, data.length)
  const at = (i: number) => {
    if (i + 32 > data.length || data.subarray(i, i + 30).some(Boolean)) return -1
    return view.getUint16(i + 30)
  }
  for (let words = 0; words <= MAX_PREFIX_WORDS; words++) {
    const prefix = data.subarray(0, 4 + 32 * words), start = prefix.length + 64
    if (at(prefix.length) !== 32 * (words + 1)) continue
    const count = at(prefix.length + 32)
    if (count < 2 || count > MAX_CALLS || start + count * 64 > data.length) continue
    const items: Uint8Array[] = []
    let pos = start + 32 * count
    for (let i = 0; i < count; i++) {
      if (at(start + 32 * i) !== pos - start) break
      const size = at(pos)
      if (size < 0 || pos + 32 + size > data.length) break
      items.push(data.subarray(pos + 32, pos + 32 + size))
      pos += 32 + paddedSize(size)
    }
    if (items.length === count && pos === data.length && sameBytes(joinBytesArray(prefix, items), data))
      return { prefix, items }
  }
}
