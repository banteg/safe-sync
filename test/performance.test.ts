// Request counts and ordering, without depending on actual network latency.
import { afterEach, expect, test } from 'bun:test'
import { decodeFunctionData, encodeFunctionResult, getAddress, toHex, type Hex } from 'viem'
import { CHAINS } from '../src/chains'
import { config, findSafe, packMultiSend, prepareTarget, readSafe, SAFE_ABI, safeTxHash, type Call, type Tx } from '../src/safe'

const safe = getAddress('0x1234567890abcdef1234567890abcdef12345678')
const target = getAddress('0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee')
const chainId = 990017
const originalFetch = fetch
afterEach(() => {
  globalThis.fetch = originalFetch
  delete config.rpc[chainId]
})
function intercept(handler: (url: URL, init: RequestInit) => Response | Promise<Response>) {
  globalThis.fetch = (async (url: string, init: RequestInit) => handler(new URL(url), init)) as typeof fetch
}
const state = { version: '1.4.1', owners: [safe], threshold: 1, nonce: 7 }
const rpc = (init: RequestInit, code = '0x60', hash?: Hex) => {
  const { id, method, params } = JSON.parse(String(init.body))
  const read = () => {
    const { functionName } = decodeFunctionData({ abi: SAFE_ABI, data: params[0].data })
    if (functionName === 'simulateAndRevert') return '0x'
    const results = { VERSION: state.version, getOwners: state.owners, getThreshold: 1n, nonce: 7n, getTransactionHash: hash }
    return encodeFunctionResult({ abi: SAFE_ABI, functionName, result: results[functionName as keyof typeof results] } as any)
  }
  const result = method === 'eth_getCode' ? code : method === 'eth_getBlockByNumber'
    ? { number: '0x1', timestamp: toHex(Math.floor(Date.now() / 1000)), transactions: [] } : read()
  return Response.json({ jsonrpc: '2.0', id, result })
}

test('discovery gives the fallback time and aborts the slow primary, and an empty chain costs only one request', async () => {
  const chain = CHAINS.find(c => c.id === 130)!
  const calls: string[] = []
  let cancelled = 0, checked = 0
  intercept((url, init) => {
    calls.push(url.host)
    if (url.host === new URL(chain.rpcs[0]).host) return new Promise((_, reject) => {
      init.signal!.addEventListener('abort', () => { cancelled++; reject(new DOMException('cancelled', 'AbortError')) })
    })
    return rpc(init)
  })
  expect(await findSafe(safe, 500, [chain.id], () => checked++)).toEqual([{ chainId: chain.id, safe, state }])
  expect([checked, cancelled, calls.length]).toEqual([1, 1, 7])
  expect(calls.slice(1).every(h => h === new URL(chain.rpcs[1]).host)).toBe(true)

  const methods: string[] = []
  intercept((_, init) => { methods.push(JSON.parse(String(init.body)).method); return rpc(init, '0x') })
  expect(await findSafe(safe, 500, [chain.id])).toEqual([])
  expect(methods).toEqual(['eth_getCode'])
})

test('changing a Safe cancels its outstanding discovery work, including the fallback', async () => {
  const stop = new AbortController()
  let requested = 0, aborted = 0
  intercept((_, init) => new Promise((_, reject) => {
    requested++
    init.signal!.addEventListener('abort', () => { aborted++; reject(new DOMException('cancelled', 'AbortError')) })
    stop.abort()
  }))
  expect(await findSafe(safe, 500, [130], undefined, stop.signal)).toEqual([])
  expect([requested, aborted]).toEqual([1, 1])
})

test('known Safes read the head, code and state together, with a fresh set for each decision', async () => {
  config.rpc[chainId] = 'https://rpc.invalid'
  const methods: string[] = []
  let release!: () => void
  const hold = new Promise<void>(resolve => { release = resolve })
  intercept(async (_, init) => {
    const method = JSON.parse(String(init.body)).method
    methods.push(method)
    if (method === 'eth_getCode') await hold
    return rpc(init)
  })
  const read = readSafe(chainId, safe)
  await Bun.sleep(0)
  release()
  expect(methods.sort()).toEqual(['eth_call', 'eth_call', 'eth_call', 'eth_call', 'eth_getBlockByNumber', 'eth_getCode'])
  expect(await read).toEqual(state)
  expect(await readSafe(chainId, safe)).toEqual(state)
  expect(methods).toHaveLength(12)
})

test('100 calls to one destination use one code probe, but every call is still in the simulation and hash check', async () => {
  config.rpc[chainId] = 'https://rpc.invalid'
  const calls: Call[] = Array.from({ length: 100 }, (_, i) => ({ to: target, value: 0n, data: toHex(i, { size: 4 }) }))
  const tx: Tx = { chainId, safe, nonce: 7, to: '0x40A2aCCbd92BCA938b02010E17A5b8929b49130D', value: '0', operation: 1, data: packMultiSend(calls) }
  const actions = calls.map(c => ({ ...c, kind: 'call' as const }))
  let probes = 0, missing = false
  const checks: string[] = []
  intercept((_, init) => {
    const { method, params } = JSON.parse(String(init.body))
    if (method === 'eth_getCode' && getAddress(params[0]) === target) {
      probes++
      if (missing) return rpc(init, '0x')
    }
    if (method === 'eth_call' && params[0].data.includes(tx.data.slice(2))) {
      checks.push(decodeFunctionData({ abi: SAFE_ABI, data: params[0].data }).functionName)
    }
    return rpc(init, '0x60', safeTxHash(tx))
  })
  const prepared = await prepareTarget({ chainId, safe }, actions, {})
  expect(prepared.error).toBeUndefined()
  expect(prepared.tx).toEqual(tx)
  expect(probes).toBe(1)
  expect(checks.sort()).toEqual(['getTransactionHash', 'simulateAndRevert'])
  missing = true
  expect((await prepareTarget({ chainId, safe }, actions, {})).error).toContain('No contract at')
  expect(probes).toBe(2)
  expect(checks).toHaveLength(2)
})
