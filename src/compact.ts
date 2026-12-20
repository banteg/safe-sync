// v4 is for one reviewed Safe transaction, possibly a MultiSend. v3 still handles
// shared payloads across chains, presentation data and larger batches.
import { getAddress, hexToBytes, keccak256 } from 'viem'
import {
  COMPACT_LIMIT as LIMIT, getData, hex, joinBytesArray, joinMultiSend, MAX_CALLS, MAX_PREFIX_WORDS,
  paddedSize, putData, reader, sameBytes, spend, splitBytesArray, splitMultiSend, writer,
  type Inner, type Reader, type Room, type Writer,
} from './linkBytes'
import { restoreOperands, separateOperands } from './operands'
import type { Batch, Tx } from './safe'

const CHECK = 4
const MODES = ['service', 'link', 'onchain'] as const
const ROWS = 0, ARRAY = 4, COLUMNS = 8, DIFFERENCES = 24, OPERANDS = 64
export const isArrayFrame = (frame: Uint8Array) => !!(frame[1] & ARRAY)
// Permanent wire IDs, independent of the app's supported deployments or trust checks.
// 0 is a literal address, 1 is the Safe. Never reorder or repurpose an ID.
const TARGETS = [
  '0x40A2aCCbd92BCA938b02010E17A5b8929b49130D',
  '0xA1dabEF33b3B82c7814B6D82A79e50F4AC44102B',
  '0x9641d764fc13c8B624c04430C7356C1C7C8102e2',
  '0xA83c336B20401Af773B6219BA5027174338D1836',
  '0xf220D3b4DFb23C4ade8C88E526C1353AbAcbC38F',
  '0x0408EF011960d02349d50286D20531229BCef773',
  '0xA238CBeb142c10Ef7Ad8442C6D1f9E89e07e7761',
  '0x38869bf66a61cF6bDB996A6aE40D5853Fd43B526',
  '0x998739BFdAAdde7C933B942a68053933098f9EDa',
].map(a => hexToBytes(a as `0x${string}`))

// A four-byte check for accidental corruption of the unfiltered frame. Signing
// and merging still use the full Safe transaction hashes and full batch key.
function checksum(flags: number, body: Uint8Array) {
  const plain = new Uint8Array(2 + body.length)
  plain.set([4, flags])
  plain.set(body, 2)
  return keccak256(plain, 'bytes').subarray(0, CHECK)
}

function readCall(r: Reader, safe: Uint8Array) {
  const flags = r.u8(), id = flags >> 3
  const to = id === 0 ? r.take(20) : id === 1 ? safe : TARGETS[id - 2]
  if (!to) throw new Error('Bad call target')
  const value = flags & 4 ? r.num() : 0n
  if ((flags & 4) && !value) throw new Error('Bad call value')
  return { op: (flags & 1) as Tx['operation'], multi: !!(flags & 2), to, value }
}

const shared = (mask: Uint8Array, i: number) => mask[i >> 3] & (1 << (i & 7))

// Equal-width calls can share constant byte positions. Store each changing
// column together. Differences are big-endian subtraction modulo 256 ** width.
function readColumns(r: Reader, count: number, differences: boolean, arrayRoom?: Room) {
  const width = r.int()
  if (count < 2 || width < 2 || width > Math.floor(LIMIT / count)) throw new Error('Bad call dimensions')
  if (arrayRoom) spend(arrayRoom, count * paddedSize(width))
  const mask = r.take(Math.ceil(width / 8))
  if (width % 8 && mask[mask.length - 1] >> (width % 8)) throw new Error('Bad column mask')
  const template = new Uint8Array(width)
  for (let i = 0; i < width; i++) if (shared(mask, i)) template[i] = r.u8()
  const rows = Array.from({ length: count }, () => template.slice())
  for (let i = 0; i < width; i++) if (!shared(mask, i)) for (const row of rows) row[i] = r.u8()
  if (differences) for (let j = 1; j < count; j++) {
    const row = rows[j]
    let carry = 0
    for (let i = width - 1; i >= 0; i--) {
      const sum = row[i] + rows[j - 1][i] + carry
      row[i] = sum
      carry = sum >> 8
    }
  }
  return rows
}

function readCalls(r: Reader, safe: Uint8Array, room: Room, columns: boolean, differences: boolean) {
  const n = r.int()
  if (!n || n > MAX_CALLS) throw new Error('Bad call count')
  spend(room, 100 + 85 * n) // selector, offset, length, padding and per-call overhead
  const rows = columns ? readColumns(r, n, differences) : undefined
  const calls: Inner[] = []
  for (let i = 0; i < n; i++) {
    const part = rows ? reader(rows[i]) : r
    const call = readCall(part, safe)
    if (call.multi) throw new Error('Nested call layout')
    calls.push({ ...call, data: getData(part, room) })
    if (rows && !part.end()) throw new Error('Trailing call bytes')
  }
  return joinMultiSend(calls)
}

// The prefix is literal. Rebuild only the final bytes[] and its offset. Each
// element is data, never another layout, even when it contains nested calls.
function readArray(r: Reader, room: Room, layout: number) {
  const words = r.u8()
  if (words > MAX_PREFIX_WORDS) throw new Error('Bad array prefix')
  const prefix = r.take(4 + 32 * words), count = r.int()
  if (count < 2 || count > MAX_CALLS) throw new Error('Bad array count')
  spend(room, prefix.length + 64 + 64 * count)
  const items = layout === ROWS ? Array.from({ length: count }, () => {
    const item = getData(r, room)
    spend(room, paddedSize(item.length) - item.length)
    return item
  }) : readColumns(r, count, layout === DIFFERENCES, room)
  return joinBytesArray(prefix, items)
}

// 4, 1xxxxxxx (layout and two mode bits), body, checksum. The high bit keeps the
// v3 and v4 headers disjoint even if the version byte alone is changed.
export function readCompact(bytes: Uint8Array): Batch {
  const flags = bytes[1], mode = MODES[flags & 3], array = isArrayFrame(bytes), layout = flags & 0x78
  if (bytes[0] !== 4 || !(flags & 0x80)) throw new Error('Unsupported batch version')
  if (!mode) throw new Error('Unsupported signing mode')
  if (![ROWS, COLUMNS, DIFFERENCES, OPERANDS].includes(layout) || (array && layout === OPERANDS))
    throw new Error('Unsupported batch layout')
  if (bytes.length > LIMIT || bytes.length < 2 + CHECK) throw new Error('Bad batch length')
  const payload = bytes.subarray(2, -CHECK)
  const body = layout === OPERANDS ? restoreOperands(payload) : payload
  if (!sameBytes(checksum(flags, body), bytes.subarray(-CHECK))) throw new Error('Batch checksum mismatch')
  const r = reader(body), room = { left: LIMIT }
  const created = r.int(), chainId = r.int(), safe = r.take(20), nonce = r.int()
  const call = readCall(r, safe), columns = layout === COLUMNS || layout === DIFFERENCES
  if (array && call.multi) throw new Error('Conflicting call layouts')
  if (columns && !call.multi && !array) throw new Error('Missing calls')
  const data = array ? readArray(r, room, layout)
    : call.multi ? readCalls(r, safe, room, columns, layout === DIFFERENCES) : getData(r, room)
  if (!r.end()) throw new Error('Trailing batch bytes')
  const tx = { chainId, safe: getAddress(hex(safe)), nonce, to: getAddress(hex(call.to)), operation: call.op, value: call.value.toString(), data: hex(data) }
  return { title: '', created, labels: {}, src: null, txs: [tx], ...(mode === 'service' ? {} : { signing: mode }) }
}

function putCall(w: Writer, call: Inner, safe: Uint8Array, multi: boolean) {
  const target = TARGETS.findIndex(a => sameBytes(a, call.to))
  const id = sameBytes(safe, call.to) ? 1 : target < 0 ? 0 : target + 2
  w.u8(call.op | (multi ? 2 : 0) | (call.value ? 4 : 0) | (id << 3))
  if (!id) w.bytes(call.to)
  if (call.value) w.num(call.value)
}

// Keep dense bytes together. Removing padding helps small ABI values but can
// interrupt long repeated runs within a contract or a packed byte string.
function dense(data: Uint8Array) {
  if (data.length < 36 || data.length % 32 !== 4) return true
  let zeros = 0
  for (const byte of data) if (!byte && ++zeros * 4 >= data.length) return false
  return true
}

function putColumns(w: Writer, rows: Uint8Array[], width: number) {
  const mask = new Uint8Array(Math.ceil(width / 8))
  for (let i = 0; i < width; i++) if (rows.every(row => row[i] === rows[0][i])) mask[i >> 3] |= 1 << (i & 7)
  w.int(width)
  w.bytes(mask)
  for (let i = 0; i < width; i++) if (shared(mask, i)) w.u8(rows[0][i])
  for (let i = 0; i < width; i++) if (!shared(mask, i)) for (const row of rows) w.u8(row[i])
}

function differences(rows: Uint8Array[]) {
  for (let j = rows.length - 1; j > 0; j--) {
    const row = rows[j]
    let borrow = 0
    for (let i = row.length - 1; i >= 0; i--) {
      const diff = row[i] - rows[j - 1][i] - borrow
      row[i] = diff
      borrow = diff < 0 ? 1 : 0
    }
  }
}

/** Additional candidates only. The caller keeps v3 unless one actually compresses better. */
export function* compactBatches(b: Batch): Generator<Uint8Array> {
  if (b.txs.length !== 1 || b.title !== '' || b.src !== null || Object.keys(b.labels).length) return
  const tx = b.txs[0], mode = MODES.indexOf(b.signing ?? 'service')
  if (mode < 0 || (tx.data.length - 2) / 2 > LIMIT) return
  const safe = hexToBytes(tx.safe), data = hexToBytes(tx.data)
  const outer = { op: tx.operation, to: hexToBytes(tx.to), value: BigInt(tx.value), data }
  const split = splitMultiSend(data)
  const calls = split?.length && data.length + 32 <= LIMIT && sameBytes(joinMultiSend(split), data) ? split : undefined
  const header = writer()
  header.int(b.created); header.int(tx.chainId); header.bytes(safe); header.int(tx.nonce)
  putCall(header, outer, safe, !!calls)
  if (calls) header.int(calls.length)
  const prefix = header.done()

  function* frame(layout: number, body: Uint8Array, payload = body) {
    if (payload.length + 2 + CHECK > LIMIT) return
    const flags = 0x80 | layout | mode
    const w = writer()
    w.u8(4); w.u8(flags); w.bytes(payload); w.bytes(checksum(flags, body))
    yield w.done()
  }
  const row = (call: Inner, raw: boolean) => {
    const w = writer()
    putCall(w, call, safe, false)
    putData(w, call.data, raw)
    return w.done()
  }
  const w = writer()
  w.bytes(prefix)
  if (calls) for (const c of calls) w.bytes(row(c, dense(c.data)))
  else putData(w, data, dense(data))
  const plain = w.done()
  yield* frame(ROWS, plain)
  const filtered = separateOperands(plain)
  if (filtered) yield* frame(OPERANDS, plain, filtered)

  function* tables(head: Uint8Array, rows: Uint8Array[], flags: number) {
    const width = rows[0].length
    if (width < 2 || width * rows.length > LIMIT || rows.some(r => r.length !== width)) return
    for (const layout of [COLUMNS, DIFFERENCES]) {
      if (layout === DIFFERENCES) differences(rows)
      const table = writer()
      table.bytes(head)
      putColumns(table, rows, width)
      yield* frame(flags | layout, table.done())
    }
  }
  if (!calls) {
    const array = splitBytesArray(data)
    if (!array) return
    const a = writer()
    a.bytes(prefix)
    a.u8((array.prefix.length - 4) / 32)
    a.bytes(array.prefix)
    a.int(array.items.length)
    const head = a.done()
    for (const item of array.items) putData(a, item, false)
    yield* frame(ARRAY, a.done())
    // Differences are computed in place. Keep the original calldata intact.
    yield* tables(head, array.items.map(item => item.slice()), ARRAY)
    return
  }
  if (calls.length < 2) return
  // Word packing saves shared padding. Raw bytes can keep rows the same width
  // even when the number of leading zeros in each amount changes.
  for (const raw of [false, true]) {
    if (raw && !calls.some(c => c.data.length >= 36 && c.data.length % 32 === 4)) break
    yield* tables(prefix, calls.map(c => row(c, raw)), 0)
  }
}
