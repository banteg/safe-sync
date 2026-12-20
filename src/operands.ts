// Reversible byte filter for batches containing EVM bytecode. Treat *any* 61 xx xx as a
// possible PUSH2, and 5b outside those operands as a possible JUMPDEST. No disassembly or
// contract knowledge is needed. False matches affect compression, never the restored bytes.
import { reader } from './linkBytes'

const PUSH2 = 0x61, JUMPDEST = 0x5b

function scan(size: number, byte: (i: number) => number) {
  const jumps: number[] = [], refs: { pos: number; before: number }[] = []
  for (let i = 0; i < size; i++) {
    const b = byte(i)
    if (b === JUMPDEST) jumps.push(i)
    if (b === PUSH2 && i + 2 < size) {
      refs.push({ pos: i, before: jumps.length })
      i += 2
    }
  }
  return { jumps, refs }
}

// After size and origin (both big-endian u16), read the stream with the operands
// removed, one code per PUSH2, then any extra bytes those codes need, in order.
//   00..0f  relative jump index (0, -1, +1, -2, ...), from the next JUMPDEST
//   10..df  absolute jump index 0..207
//   e0..ef  absolute jump index 208..4095, one more byte
//   f0..fe  literal 0..3839, one more byte
//   ff      two literal bytes
export function restoreOperands(bytes: Uint8Array): Uint8Array {
  const r = reader(bytes)
  const size = r.u8() * 256 + r.u8(), origin = r.u8() * 256 + r.u8()
  if (origin >= size || (bytes.length - 4) * 3 < size * 2) throw new Error('Bad operand header')
  const out = new Uint8Array(size)
  const { jumps, refs } = scan(size, i => out[i] = r.u8())
  if (!jumps.length || !refs.length) throw new Error('Missing operands')
  const codes = r.take(refs.length)
  for (let i = 0; i < refs.length; i++) {
    const { pos, before } = refs[i], code = codes[i]
    let value: number
    if (code >= 0xf0) {
      value = code === 0xff ? r.u8() * 256 + r.u8() : (code - 0xf0) * 256 + r.u8()
      if (code === 0xff && value < 0xf00) throw new Error('Bad literal')
    } else {
      const rank = code < 16 ? before + (code % 2 ? -(code + 1) / 2 : code / 2)
        : code < 0xe0 ? code - 16 : (code - 0xe0) * 256 + r.u8()
      if (rank < 0 || rank >= jumps.length || jumps[rank] < origin || (code >= 0xe0 && rank < 208))
        throw new Error('Bad jump index')
      value = jumps[rank] - origin
    }
    out[pos + 1] = value >> 8
    out[pos + 2] = value
  }
  if (!r.end()) throw new Error('Trailing operands')
  return out
}

export function separateOperands(bytes: Uint8Array): Uint8Array | undefined {
  if (bytes.length > 0xffff) return
  const main: number[] = []
  const { jumps, refs } = scan(bytes.length, i => {
    main.push(bytes[i])
    return bytes[i]
  })
  if (jumps.length < 4 || refs.length < 8) return
  const values = refs.map(({ pos }) => bytes[pos + 1] * 256 + bytes[pos + 2])
  // Estimate where code starts. The first offset to reach the largest count wins.
  // Bound the search independently of device speed. Only the writer does this work.
  const counts = new Uint16Array(bytes.length), sample = values.slice(0, 512)
  let origin = 0, best = 0
  for (const jump of jumps.slice(0, 512)) for (const value of sample) {
    const offset = jump - value
    if (offset >= 0 && ++counts[offset] > best) { origin = offset; best = counts[offset] }
  }
  if (best < 4) return
  const ranks = new Map(jumps.map((jump, i) => [jump - origin, i]))
  const codes: number[] = [], extra: number[] = []
  for (let i = 0; i < refs.length; i++) {
    const value = values[i], rank = ranks.get(value)
    if (rank !== undefined) {
      const delta = rank - refs[i].before
      if (delta >= -8 && delta < 8) { codes.push(delta < 0 ? -2 * delta - 1 : 2 * delta); continue }
      if (rank < 208) { codes.push(16 + rank); continue }
      if (rank < 4096) { codes.push(0xe0 + (rank >> 8)); extra.push(rank & 255); continue }
    }
    if (value < 0xf00) codes.push(0xf0 + (value >> 8))
    else { codes.push(0xff); extra.push(value >> 8) }
    extra.push(value & 255)
  }
  const out = new Uint8Array(4 + main.length + codes.length + extra.length)
  out.set([bytes.length >> 8, bytes.length, origin >> 8, origin])
  out.set(main, 4)
  out.set(codes, 4 + main.length)
  out.set(extra, 4 + main.length + codes.length)
  return out
}
