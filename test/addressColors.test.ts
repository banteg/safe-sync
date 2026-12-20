import { expect, test } from 'bun:test'
import { getAddress, numberToHex } from 'viem'
import { addressKey, AddressColors } from '../src/addressColors'
import { SENTINEL, ZERO } from '../src/safe'

const address = (n: number) => numberToHex(n, { size: 20 })

test('address identity ignores case and excludes hashes, zero and the owner-list marker', () => {
  expect(addressKey(getAddress(address(186)))).toBe(address(186))
  for (const value of [ZERO, SENTINEL, numberToHex(186, { size: 32 }), '0x0000…00BA']) expect(addressKey(value)).toBeUndefined()
})

test('a review separates crowded targets regardless of order and keeps existing colors as details arrive', () => {
  // These targets normally get 18°, 14° and 22°. The fourth has room to keep its usual hue.
  const targets = [197, 320, 400, 133].map(address)
  const a = new AddressColors(), b = new AddressColors()
  a.reserve(targets)
  b.reserve([...targets].reverse().map(x => getAddress(x)))
  const hues = targets.map(x => a.hue(x))
  expect(hues[0]).toBe(18)
  expect(hues[3]).toBe(96)
  for (const [i, hue] of hues.entries()) {
    for (const other of hues.slice(i + 1)) {
      const delta = Math.abs(hue - other)
      expect(Math.min(delta, 360 - delta)).toBeGreaterThanOrEqual(32)
    }
  }
  expect(targets.map(x => b.hue(x))).toEqual(hues)
  a.reserve([address(102), ...targets])
  a.hue(address(419))
  expect(targets.map(x => a.hue(x))).toEqual(hues)
})

test('hue spacing wraps at zero and uses the whole circle before repeating', () => {
  const colors = new AddressColors()
  expect(colors.hue(address(102))).toBe(0)
  expect(colors.hue(address(186))).toBe(180) // 359° is one degree away
  const more = Array.from({ length: 358 }, (_, i) => colors.hue(address(1000 + i)))
  expect(new Set([0, 180, ...more]).size).toBe(360)
  expect(colors.hue(address(400))).toBe(22)
  expect(colors.hue(address(186))).toBe(180)
})
