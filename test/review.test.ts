// What a signer is shown a transaction does, read from its exact bytes: every call, the Safe's own owner changes included,
// decoded only through an explainer (its verified ABI, see verified.test.ts) and identically whether it goes to the Safe
// itself or to any other contract; MultiSend's inner calls one by one; anything else undecoded, with its selector and bytes.
import { expect, test } from 'bun:test'
import { concat, encodeFunctionData, encodePacked, parseAbi, size, toFunctionSelector, type AbiFunction, type Address, type Hex } from 'viem'
import { allSteps, describe, packMultiSend, SAFE_ABI, unpackMultiSend, type Explainer, type Step, type Tx } from '../src/safe'
import { exact, type Origin } from '../src/verified'
import { groupReviews, ownerChange, reviewKeys } from '../src/review'

const SAFE = '0x6d447e544D01a59cb0774763bf15526574CffFeD' as Address
const VAULT = '0x2889302a794dA87fBF1D6Db415C1492194663D13' as Address
const SINGLETON = '0x41675C099F32341bf84BFc5382aF534df5C7461a' as Address // Safe 1.4.1, what a Safe proxy resolves to
const MULTISEND = '0x40A2aCCbd92BCA938b02010E17A5b8929b49130D' as Address // 1.3.0 MultiSendCallOnly
const OLD = '0x99BC02c239025E431D5741cC1DbA8CE77fc51CE3' as Address, NEW = '0xBd0a74e51729a4D0B92742e67183C4cBc97bCA92' as Address
const ABI = parseAbi([
  'function configureReserve(address reserve, uint256 limit)',
  'function transfer(address to, uint256 amount)',
  'function multiSend(bytes transactions)',
])
const fns = (abi: readonly unknown[]) => abi.filter((f: any) => f.type === 'function') as AbiFunction[]
const configure = encodeFunctionData({ abi: ABI, functionName: 'configureReserve', args: [SAFE, 372819n] })
const swap = encodeFunctionData({ abi: SAFE_ABI, functionName: 'swapOwner', args: ['0x0000000000000000000000000000000000000001', OLD, NEW] })
const threshold = encodeFunctionData({ abi: SAFE_ABI, functionName: 'changeThreshold', args: [2n] })
const call = (data: Hex, over: Partial<Tx> = {}): Tx => ({ chainId: 1, safe: SAFE, nonce: 0, to: VAULT, value: '0', data, operation: 0, ...over })
const contract = (address: Address, name: string) => ({ chainId: 1, address, name, match: 'exact_match' as const, at: 0 })
const vault: Origin = { called: contract(VAULT, 'Vault') }
const proxy: Origin = { called: contract(SAFE, 'SafeProxy'), impl: { ...contract(SINGLETON, 'Safe'), asOf: 1 } }
/** An explainer that knows these functions, exactly, as a verified ABI would; anything else it can't explain. */
const knows = (list: AbiFunction[], from: Origin = vault): Explainer => (_, data) => {
  const fn = list.find(f => toFunctionSelector(f) === data.slice(0, 10))
  if (!fn) return { state: 'final', why: 'Its verified ABI has no such function' }
  try { return { fn, args: exact(fn, data), from } } catch { return { state: 'final', why: `The bytes aren't exactly what ${fn.name} encodes` } }
}
/** Records what it's asked about. */
const asking = (explain?: Explainer) => {
  const asked: [Address, Hex][] = []
  return { asked, explain: ((to, data) => (asked.push([to, data]), explain ? explain(to, data) : { state: 'idle', why: 'Not looked up on Sourcify yet' })) as Explainer }
}
/** The same bytes to the Safe and to another contract are the same step, apart from the target. */
const sameEitherWay = (data: Hex, explain?: Explainer, value = '0'): Step => {
  const [self] = describe(call(data, { to: SAFE, value }), explain), [other] = describe(call(data, { value }), explain)
  expect(self.target).toBe(SAFE)
  expect<Step>({ ...self, target: VAULT }).toEqual(other)
  return self
}

test('without an explainer nothing is decoded: not an owner change on the Safe, not a well-known token function anywhere', () => {
  const transfer = encodeFunctionData({ abi: ABI, functionName: 'transfer', args: [SAFE, 5n] })
  for (const data of [swap, threshold, configure, transfer, '0x12345678' as Hex]) {
    const s = sameEitherWay(data)
    expect(s).toEqual({ target: SAFE, op: 0, value: 0n, data, fn: `unknown ${data.slice(0, 10)}`, args: [], raw: data, look: { state: 'idle', why: 'Not looked up on Sourcify yet' } })
  }
  // Only a call without calldata says what it is by itself, and it says the same either way.
  expect(sameEitherWay('0x', undefined, '7')).toEqual({ target: SAFE, op: 0, value: 7n, data: '0x', fn: 'send native', args: [] })
  expect(sameEitherWay('0x').fn).toBe('(empty call)')
})

test("a call to the Safe itself goes through the explainer like any other: asked about the Safe's address, shown as it answers", () => {
  // The Safe is a proxy: its owner functions decode only by the implementation's verified ABI, and say so.
  const { asked, explain } = asking(knows(fns(SAFE_ABI), proxy))
  const s = sameEitherWay(swap, explain)
  expect(asked).toEqual([[SAFE, swap], [VAULT, swap]])
  expect([s.fn, s.args.map(a => [a.name, a.param.type, a.value]), s.from, s.raw, s.look]).toEqual(['swapOwner', [
    ['prevOwner', 'address', '0x0000000000000000000000000000000000000001'], ['oldOwner', 'address', OLD], ['newOwner', 'address', NEW],
  ], proxy, undefined, undefined])
  expect(sameEitherWay(threshold, explain).args.map(a => a.value)).toEqual([2n])

  // Nothing of its own is put in where the explainer has nothing: a Safe not verified, not looked up yet, being looked up,
  // or failing, shows its owner change undecoded with the explainer's reason, as for any other contract.
  for (const look of [{ state: 'final', why: 'Not verified on Sourcify for this chain' }, { state: 'idle', why: 'Not looked up on Sourcify yet' },
    { state: 'loading', why: 'Looking up' }, { state: 'error', why: 'Sourcify: Unreachable' }] as const)
    expect(sameEitherWay(swap, () => look)).toMatchObject({ fn: 'unknown 0xe318b52b', args: [], raw: swap, look })
  // An unknown function on the Safe: looked up and undecoded, like an unknown function anywhere.
  const unknown = sameEitherWay('0x12345678', knows(fns(SAFE_ABI), proxy))
  expect([unknown.raw, unknown.look]).toEqual(['0x12345678', { state: 'final', why: 'Its verified ABI has no such function' }])
  // Owner calls with bytes that aren't exactly what they encode: one more, one fewer, an address with high bits set.
  for (const data of [concat([swap, '0x00']), swap.slice(0, -2) as Hex, `${swap.slice(0, 10)}${'ff'.repeat(12)}${swap.slice(34)}` as Hex])
    expect(sameEitherWay(data, knows(fns(SAFE_ABI), proxy)).raw).toBe(data)
})

test("another contract's call decodes to its exact values through the explainer, and says where its ABI came from", () => {
  const max = (1n << 256n) - 1n, data = encodeFunctionData({ abi: ABI, functionName: 'configureReserve', args: [VAULT, max] })
  const [s] = describe(call(data), knows(fns(ABI)))
  expect([s.target, s.fn, s.args.map(a => a.value), s.from, s.raw]).toEqual([VAULT, 'configureReserve', [VAULT, max], vault, undefined])
  for (const bad of [concat([configure, '0x00']), configure.slice(0, -2) as Hex, `${configure.slice(0, 10)}${'ff'.repeat(12)}${SAFE.slice(2).toLowerCase()}${configure.slice(74)}` as Hex])
    expect(describe(call(bad), knows(fns(ABI)))[0].raw).toBe(bad)
})

const wrappers = parseAbi([
  'function multicall(bytes[] data)',
  'function multicall(uint256 deadline, bytes[] data)',
  'function aggregate3((address target, bool allowFailure, bytes callData)[] calls)',
  'function aggregate3Value((address target, bool allowFailure, uint256 value, bytes callData)[] calls)',
  'function tryAggregate(bool requireSuccess, (address,bytes)[] calls)',
  'function execTransactionFromModule(address to, uint256 value, bytes data, uint8 operation)',
  'function safeCreate2(bytes32 salt, bytes initializationCode)',
  'function unrelated(address target, bytes[] data)',
])
const wrap = (data: Hex[]) => encodeFunctionData({ abi: wrappers, functionName: 'multicall', args: [data] })
const decode = knows([...fns(ABI), ...fns(wrappers)])

test('display groups use the exact signed envelope and independent, matching interpretations', () => {
  const a = call(swap, { to: SAFE }), b = { ...a, chainId: 10, nonce: 45 }
  const [first] = describe(a, knows(fns(SAFE_ABI), proxy))
  const [second] = describe(b, knows(fns(SAFE_ABI), {
    called: { chainId: 10, address: SAFE, name: 'SafeProxy' }, onchain: { runtimeHash: '0xab', blockNumber: 100n },
    impl: { ...contract(VAULT, 'SafeL2'), chainId: 10, asOf: 2 },
  }))
  const groups = (tx: Tx, step = second, raw = false) => groupReviews([a, tx], [reviewKeys(a, [first]), reviewKeys(tx, [step])], raw)
  expect(groups(b)).toHaveLength(1)
  expect(groups(b)[0].txs).toEqual([a, b])
  expect(first.from?.impl?.name).toBe('Safe')
  expect(second.from?.impl?.name).toBe('SafeL2')
  expect(groups({ ...b, safe: VAULT })).toHaveLength(2) // the first argument is only a list marker for the Safe itself
  for (const changed of [{ operation: 1 as const }, { value: '1' }, { to: VAULT }, { data: threshold }]) {
    for (const raw of [true, false]) expect(groups({ ...b, ...changed }, second, raw)).toHaveLength(2)
  }
  const [unknown] = describe(b)
  expect(groups(b, unknown).map(g => g.conflict)).toEqual([false, false])
  for (const change of [
    { fn: 'other' }, { target: VAULT }, { op: 1 }, { value: 1n }, { predictedAddress: NEW },
    { mutability: 'payable' as const }, { allowFailure: false }, { data: threshold },
    { args: second.args.map(arg => ({ ...arg, name: 'recipient' })) },
    { args: second.args.map(arg => ({ ...arg, param: { type: 'uint160' } })) },
  ]) {
    expect(groups(b, { ...second, ...change }).map(g => g.conflict)).toEqual([true, true])
    expect(groups(b, { ...second, ...change }, true)).toHaveLength(1)
  }
  const nested = (index: number, calls: Step[]) => reviewKeys(a, [{ ...first, nested: { index, calls } }])
  const outer = nested(0, [first, second])
  expect(nested(1, [first, second]).key).not.toBe(outer.key)
  expect(nested(0, [second, unknown]).key).not.toBe(nested(0, [unknown, second]).key)
})

test('only a verified direct self-call with the exact Safe ABI gets an owner summary', () => {
  const a = call(threshold, { to: SAFE }), b = { ...a, safe: VAULT }
  const [step] = describe(a, knows(fns(SAFE_ABI), proxy))
  expect(ownerChange(step, a.safe)).toBe('changeThreshold')
  expect(ownerChange(step, b.safe)).toBeUndefined()
  expect(ownerChange(step)).toBeUndefined() // a nested call through another contract
  expect(groupReviews([a, b], [reviewKeys(a, [step]), reviewKeys(b, [step])], false)).toHaveLength(2)
  for (const override of [
    { from: undefined }, { op: 1 }, { value: 1n }, { allowFailure: true }, { mutability: 'payable' as const },
    { args: [{ ...step.args[0], name: 'fee' }] }, { args: [{ ...step.args[0], param: { type: 'bytes32' } }] },
  ]) expect(ownerChange({ ...step, ...override }, SAFE)).toBeUndefined()
})

test('one independently verified scalar can differ without hiding any other change or repeating the sequence', () => {
  const at = (n: bigint) => encodeFunctionData({ abi: SAFE_ABI, functionName: 'changeThreshold', args: [n] })
  const self = (data: Hex) => ({ to: SAFE, value: 0n, data })
  const tx = (...data: Hex[]) => call(packMultiSend(data.map(self)), { to: MULTISEND, operation: 1 })
  const a = tx(swap, swap, at(3n)), b = { ...a, chainId: 10 }, c = { ...tx(swap, swap, at(4n)), chainId: 8453 }
  const explain = knows(fns(SAFE_ABI), proxy)
  const together = (txs: Tx[], raw = false) => groupReviews(txs, txs.map(t => reviewKeys(t, describe(t, explain))), raw)
  const groups = together([a, b, c])
  expect(groups).toHaveLength(1)
  expect(groups[0].difference).toMatchObject({ index: 2, arg: 0 })
  expect(groups[0].difference!.variants.map(v => [v.txs, v.step.args[0].value])).toEqual([[[a, b], 3n], [[c], 4n]])
  expect(together([a, c, b])[0].txs).toEqual([a, c, b])
  expect(together([tx('0x', at(3n)), tx('0x', at(4n))])[0].difference?.index).toBe(1)
  expect(together([a, b, c], true).map(g => g.txs)).toEqual([[a, b], [c]])
  expect(together([a, b])[0].difference).toBeUndefined()
  // No inferred correspondence between repeated or reordered functions or a change to the linked list.
  const changedPrevious = encodeFunctionData({ abi: SAFE_ABI, functionName: 'swapOwner', args: [VAULT, OLD, NEW] })
  const pairs: [Tx, Tx][] = [
    [a, tx(at(4n), swap, swap)], [a, tx(swap, changedPrevious, at(4n))], [a, { ...c, value: '1' }],
    [a, { ...c, to: VAULT }], [a, { ...c, operation: 0 }], [tx(swap, at(3n)), tx(changedPrevious, at(3n))],
    [tx(at(1n), at(2n)), tx(at(1n), at(3n))], [tx(swap, threshold), tx(threshold, swap)],
    [a, { ...c, data: packMultiSend([self(swap), self(swap), { ...self(at(4n)), value: 1n }]) }],
    [a, { ...c, data: packMultiSend([self(swap), self(swap), { ...self(at(4n)), to: VAULT }]) }],
    [a, tx(swap, '0x12345678', at(4n))],
  ]
  for (const pair of pairs) expect(together(pair)).toHaveLength(2)
  const missing = [a, c].map(t => reviewKeys(t, describe(t, t === a ? explain : undefined)))
  expect(groupReviews([a, c], missing, false)).toHaveLength(2)
  const wrongName = knows(fns(parseAbi(['function changeThreshold(uint256 fee)'])), proxy)
  const direct = [call(at(3n), { to: SAFE }), call(at(4n), { to: SAFE })]
  expect(groupReviews(direct, direct.map((t, i) => reviewKeys(t, describe(t, i ? wrongName : explain))), false)).toHaveLength(2)
  const nested = [call(wrap([configure])), call(wrap([encodeFunctionData({ abi: ABI, functionName: 'configureReserve', args: [SAFE, 1n] })]))]
  expect(groupReviews(nested, nested.map(t => reviewKeys(t, describe(t, decode))), false)).toHaveLength(2)
})

test('multicall decodes exact children in order, with their own ABI provenance, and keeps the original arguments', () => {
  const extra = concat([configure, '0x01'])
  const data = encodeFunctionData({ abi: wrappers, functionName: 'multicall', args: [123n, [wrap([configure, extra]), '0x12345678']] })
  const { asked, explain } = asking(decode)
  const list = describe(call(packMultiSend([{ to: VAULT, value: 3n, data }]), { to: MULTISEND, operation: 1 }), explain)
  expect(list).toHaveLength(1)
  expect(list[0].nested?.index).toBe(1)
  expect(list[0].args.map(a => a.value)).toEqual([123n, [wrap([configure, extra]), '0x12345678']])
  expect([...allSteps(list)].map(s => [s.fn, s.raw, s.from])).toEqual([
    ['multicall', undefined, vault], ['multicall', undefined, vault], ['configureReserve', undefined, vault],
    [`unknown ${extra.slice(0, 10)}`, extra, undefined], ['unknown 0x12345678', '0x12345678', undefined],
  ])
  expect(asked).toEqual([data, wrap([configure, extra]), configure, extra, '0x12345678' as Hex].map(d => [VAULT, d]))
  expect(describe(call(data))[0].raw).toBe(data)
  expect(describe(call(concat([data, '0x00'])), decode)[0].nested).toBeUndefined()
})

test('only an exact call to the Immutable Create2 Factory predicts an address', () => {
  const to = '0x0000000000FFe8B47B3e2130213B802212439497'
  const explain = knows(fns(wrappers), { called: contract(to, 'ImmutableCreate2Factory') })
  const salt = `0x${'00'.repeat(31)}42` as Hex, code = '0x6001600c60003960016000f300'
  const data = encodeFunctionData({ abi: wrappers, functionName: 'safeCreate2', args: [salt, code] })
  const [step] = describe(call(packMultiSend([{ to, value: 0n, data }]), { to: MULTISEND, operation: 1 }), explain)
  // Factory.findCreate2Address(salt, code)
  expect(step.predictedAddress).toBe('0x8f5216819AcCBADa7Ae6396Da34DB400BeB06c1c')
  expect(step.args.map(a => a.value)).toEqual([salt, code])
  expect(step.nested).toBeUndefined()
  expect(describe(call(data, { to }))[0].predictedAddress).toBeUndefined()
  expect(describe(call(data), decode)[0].predictedAddress).toBeUndefined()
  expect(describe(call(data, { to, operation: 1 }), explain)[0].predictedAddress).toBeUndefined()
  expect(describe(call(concat([data, '0x00']), { to }), explain)[0].predictedAddress).toBeUndefined()
})

test('an opaque argument never triggers an inner lookup even if it contains a known call', () => {
  const { asked, explain } = asking(decode)
  const data = [
    encodeFunctionData({ abi: wrappers, functionName: 'safeCreate2', args: [`0x${'00'.repeat(32)}`, configure] }),
    encodeFunctionData({ abi: wrappers, functionName: 'unrelated', args: [SAFE, [configure, swap]] }),
    packMultiSend([{ to: SAFE, value: 0n, data: swap }]), // a different contract's multiSend
    wrap([]),
  ]
  for (const d of data) expect(describe(call(d), explain)[0].nested).toBeUndefined()
  expect(asked).toEqual(data.map(d => [VAULT, d]))
})

test('aggregate calls resolve each target independently and preserve values, flags and positional tuples', () => {
  const aggregate = encodeFunctionData({ abi: wrappers, functionName: 'aggregate3Value', args: [[
    { target: SAFE, allowFailure: false, value: 0n, callData: swap },
    { target: VAULT, allowFailure: true, value: 2n ** 100n, callData: swap },
    { target: NEW, allowFailure: false, value: 7n, callData: '0x' },
  ]] })
  const { asked, explain } = asking((to, data) => (to === SAFE ? knows(fns(SAFE_ABI), proxy) : decode)(to, data))
  const children = describe(call(aggregate), explain)[0].nested!.calls
  expect(asked).toEqual([[VAULT, aggregate], [SAFE, swap], [VAULT, swap]])
  expect(children.map(c => [c.target, c.fn, c.value, c.allowFailure, c.from])).toEqual([
    [SAFE, 'swapOwner', 0n, false, proxy], [VAULT, 'unknown 0xe318b52b', 2n ** 100n, true, undefined],
    [NEW, 'send native', 7n, false, undefined],
  ])
  const positional = encodeFunctionData({ abi: wrappers, functionName: 'tryAggregate', args: [true, [[SAFE, threshold]]] })
  expect(describe(call(positional), explain)[0].nested).toMatchObject({ index: 1, calls: [{ target: SAFE, fn: 'changeThreshold' }] })
})

test('Safe execution keeps operation and value and only unpacks an exact nested MultiSend', () => {
  const inner = packMultiSend([{ to: VAULT, value: 9n, data: configure }])
  const signed = encodeFunctionData({ abi: SAFE_ABI, functionName: 'execTransaction', args: [VAULT, 13n, configure, 0, 0n, 0n, 0n, OLD, NEW, '0x0102'] })
  const [outer] = describe(call(signed, { to: SAFE }), (to, data) => to === SAFE ? knows(fns(SAFE_ABI), proxy)(to, data) : decode(to, data))
  expect(outer.nested).toMatchObject({ index: 2, calls: [{ target: VAULT, op: 0, value: 13n, fn: 'configureReserve' }] })
  expect(outer.args.at(-1)?.value).toBe('0x0102')
  const exec = (data: Hex, op = 1) => encodeFunctionData({ abi: wrappers, functionName: 'execTransactionFromModule', args: [MULTISEND, 0n, data, op] })
  const [parent] = describe(call(exec(inner)), decode)
  expect(parent.nested?.calls[0]).toMatchObject({ op: 1, target: MULTISEND, fn: 'multiSend' })
  expect(parent.nested?.calls[0].nested?.calls).toMatchObject([{ target: VAULT, value: 9n, fn: 'configureReserve' }])
  expect(describe(call(exec(inner, 2)), decode)[0].nestedError).toBeDefined()
  const bad = encodeFunctionData({ abi: ABI, functionName: 'multiSend', args: ['0x0123'] })
  const broken = describe(call(exec(bad)), decode)[0].nested!.calls[0]
  expect(broken.nestedError).toBeDefined()
  expect(broken.nested).toBeUndefined()
  expect(broken.data).toBe(bad)
  const emptyInput = encodeFunctionData({ abi: ABI, functionName: 'multiSend', args: ['0x'] })
  const [empty] = describe(call(emptyInput, { to: MULTISEND }), decode)
  expect([empty.fn, empty.nested, empty.nestedError]).toEqual(['multiSend', undefined, undefined])
})

test('nesting limits leave an explicit warning and the entire unexpanded group, never a partial list', () => {
  let data = configure
  for (let i = 0; i < 8; i++) data = wrap([data])
  const steps = [...allSteps(describe(call(data), decode))]
  expect(steps).toHaveLength(5)
  expect(steps.at(-1)!.nestedError).toContain('limit')
  const large = wrap(Array(129).fill(configure))
  const { asked, explain } = asking(decode)
  const [s] = describe(call(large), explain)
  expect(asked).toEqual([[VAULT, large]])
  expect(s.nested).toBeUndefined()
  expect(s.nestedError).toContain('limit')
  expect(s.data).toBe(large)
  expect(s.args[0].value).toHaveLength(129)
})

test('verified decoding checks both selector and canonical arguments, including functions with no inputs', () => {
  const [configureFn, transfer] = fns(ABI)
  expect(exact(configureFn, configure)).toEqual([SAFE, 372819n])
  expect(() => exact(transfer, configure)).toThrow() // same argument types, wrong selector
  expect(() => exact(configureFn, `${configure}00`)).toThrow()
  const [ping] = fns(parseAbi(['function ping()']))
  expect(exact(ping, toFunctionSelector(ping))).toEqual([])
  expect(() => exact(ping, `${toFunctionSelector(ping)}00`)).toThrow()
})

test("MultiSend's inner calls each go through the explainer, the Safe's own as any other; a MultiSend whose bytes don't split exactly stays whole", () => {
  const inner = [
    { to: VAULT, value: 0n, data: configure }, { to: SAFE, value: 0n, data: swap }, { to: SAFE, value: 0n, data: '0x12345678' as Hex },
    { to: VAULT, value: 0n, data: swap }, { to: VAULT, value: 5n, data: '0xdeadbeef' as Hex },
  ]
  const batch = call(packMultiSend(inner), { to: MULTISEND, operation: 1 })
  // One verified ABI per contract, as Sourcify would have them: the Safe's resolved through its proxy.
  const { asked, explain } = asking((to, data) => (to === SAFE ? knows(fns(SAFE_ABI), proxy) : knows(fns(ABI)))(to, data))
  const steps = describe(batch, explain)
  expect(asked).toEqual(inner.map(c => [c.to, c.data]))
  expect(steps.map(s => [s.fn, s.op, s.target, s.value, s.from, s.raw])).toEqual([
    ['configureReserve', 0, VAULT, 0n, vault, undefined], ['swapOwner', 0, SAFE, 0n, proxy, undefined], ['unknown 0x12345678', 0, SAFE, 0n, undefined, '0x12345678'],
    ['unknown 0xe318b52b', 0, VAULT, 0n, undefined, swap], ['unknown 0xdeadbeef', 0, VAULT, 5n, undefined, '0xdeadbeef'],
  ])
  // An inner call is the same step as that call made alone.
  for (const [i, c] of inner.entries()) expect(steps[i]).toEqual(describe(call(c.data, { to: c.to, value: String(c.value) }), explain)[0])
  // Without an explainer, every inner call with calldata stays undecoded: owner changes too.
  expect(describe(batch).map(s => [s.target, s.raw, s.look?.state])).toEqual(inner.map(c => [c.to, c.data, 'idle']))

  const whole = (packed: Hex) => {
    const data = encodeFunctionData({ abi: ABI, functionName: 'multiSend', args: [packed] })
    expect(() => unpackMultiSend(data)).toThrow()
    expect(describe(call(data, { to: MULTISEND, operation: 1 }), explain)).toEqual([{ target: MULTISEND, op: 1, value: 0n, data, fn: 'unknown 0x8d80ff0a', args: [], raw: data }])
  }
  const one = encodePacked(['uint8', 'address', 'uint256', 'uint256', 'bytes'], [0, SAFE, 0n, BigInt(size(swap)), swap])
  whole(one.slice(0, -2) as Hex) // its data cut short
  whole(concat([one, '0x00'])) // a stray byte after the last call
  whole(`0x02${one.slice(4)}` as Hex) // an operation MultiSend doesn't have
  whole(encodePacked(['uint8', 'address', 'uint256', 'uint256'], [0, VAULT, 0n, 1n << 255n])) // a length past the end
  // Extra bytes after the multiSend's own encoding.
  const padded = concat([encodeFunctionData({ abi: ABI, functionName: 'multiSend', args: [one] }), '0x00'])
  expect(describe(call(padded, { to: MULTISEND, operation: 1 }))[0].raw).toBe(padded)
  const good = packMultiSend([{ to: SAFE, value: 1n, data: '0x' }])
  expect(unpackMultiSend(good)).toEqual([{ operation: 0, to: SAFE, value: 1n, data: '0x' }])
  const replace = (at: number, byte: string) => (good.slice(0, 2 + 2 * at) + byte + good.slice(4 + 2 * at)) as Hex
  for (const bad of [replace(0, 'ff'), replace(35, '21'), replace(67, '56'), replace(size(good) - 1, '01'), good.slice(0, -1) as Hex]) {
    expect(() => unpackMultiSend(bad)).toThrow()
    expect(describe(call(bad, { to: MULTISEND, operation: 1 }))[0].raw).toBe(bad)
  }
})
