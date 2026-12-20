import { isAddress, keccak256, type Address } from 'viem'
import { SENTINEL, ZERO } from './safe'

/** Use the whole value for comparisons. The zero address and owner-list marker stay neutral. */
export function addressKey(value: string): Address | undefined {
  if (value === ZERO || value === SENTINEL || !isAddress(value, { strict: false })) return
  return value.toLowerCase() as Address
}

const distance = (a: number, b: number) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b))

/** A review keeps its assignments as lookups finish, rows expand and signatures arrive. */
export class AddressColors {
  private readonly assigned = new Map<Address, number>()
  // Distance from each hue to the closest one in use. Work stays bounded even for thousands of calls.
  private readonly gap = new Uint8Array(360).fill(180)

  /** Give known targets priority over arguments, independent of call order and checksum case. */
  reserve(targets: Iterable<Address>) {
    const fresh = new Set<Address>()
    for (const target of targets) {
      const key = addressKey(target)
      if (key && !this.assigned.has(key)) fresh.add(key)
    }
    for (const key of [...fresh].sort()) this.hue(key)
  }

  hue(key: Address) {
    const previous = this.assigned.get(key)
    if (previous !== undefined) return previous
    const preferred = parseInt(keccak256(key).slice(2, 6), 16) % 360
    let hue = preferred
    if (this.assigned.size < 360) {
      // Keep the address's usual color unless it's crowded. Prefer the nearest equally open gap.
      if (this.gap[hue] < 32) {
        for (let h = 0; h < 360; h++) {
          if (this.gap[h] > this.gap[hue] || (this.gap[h] === this.gap[hue] && distance(h, preferred) < distance(hue, preferred))) hue = h
        }
      }
      for (let h = 0; h < 360; h++) this.gap[h] = Math.min(this.gap[h], distance(h, hue))
    }
    this.assigned.set(key, hue)
    return hue
  }
}
