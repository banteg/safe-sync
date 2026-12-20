// Request counts and ordering, without depending on actual network latency.
import { afterEach, expect, test } from 'bun:test'
import { decodeFunctionData, encodeFunctionResult, getAddress, toHex, type Hex } from 'viem'
import { CHAINS } from '../src/chains'
import { checkedSafe, client, config, findSafe, packMultiSend, prepareTarget, readSafe, reviewSafe, SAFE_ABI, safeTxHash, simulate, transactionClient, type Call, type Tx } from '../src/safe'
import * as svc from '../src/service'

const safe = getAddress('0x1234567890abcdef1234567890abcdef12345678')
const target = getAddress('0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee')
const chainId = 990017
const originalFetch = fetch, originalGap = svc.config.gapMs
afterEach(() => {
  globalThis.fetch = originalFetch
  delete config.rpc[chainId]
  delete svc.config.service[chainId]
  svc.config.gapMs = originalGap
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

test('a slow working primary can still finish after the fallback fails', async () => {
  const primary = new URL(CHAINS.find(c => c.id === 130)!.rpcs[0]).host
  let release!: () => void
  const waiting = new Promise<void>(resolve => { release = resolve })
  const hosts: string[] = []
  intercept(async (url, init) => {
    hosts.push(url.host)
    if (url.host !== primary) {
      setTimeout(release, 10)
      return new Response(null, { status: 503 })
    }
    await waiting
    init.signal!.throwIfAborted()
    return rpc(init)
  })
  expect(await findSafe(safe, 400, [130])).toEqual([{ chainId: 130, safe, state }])
  expect(hosts.filter(h => h === primary)).toHaveLength(6)
  expect(hosts.filter(h => h !== primary)).toHaveLength(1)
})

test('discovery retries a rate-limited single RPC once, within the overall deadline', async () => {
  config.rpc[chainId] = 'https://rpc.invalid'
  let probes = 0
  intercept((_, init) => {
    if (JSON.parse(String(init.body)).method === 'eth_getCode' && ++probes === 1)
      return new Response(null, { status: 429 })
    return rpc(init)
  })
  expect(await findSafe(safe, 800, [chainId])).toEqual([{ chainId, safe, state }])
  expect(probes).toBe(2)

  probes = 0
  intercept(() => { probes++; return new Response(null, { status: 429 }) })
  expect(await findSafe(safe, 40, [chainId])).toEqual([{ chainId, safe, error: 'timed out' }])
  await Bun.sleep(170)
  expect(probes).toBe(1)
})

test('an empty result cannot obscure a delayed missing-contract diagnosis, including during a hash check', async () => {
  config.rpc[chainId] = 'https://rpc.invalid'
  const tx: Tx = { chainId, safe, nonce: 7, to: target, value: '0', operation: 0, data: '0x' }
  let codeReads = 0
  intercept(async (_, init) => {
    const { method, id } = JSON.parse(String(init.body))
    if (method === 'eth_getCode') { codeReads++; await Bun.sleep(15) }
    if (method === 'eth_getBlockByNumber') return rpc(init)
    return Response.json({ jsonrpc: '2.0', id, result: method === 'eth_chainId' ? toHex(chainId) : '0x' })
  })
  await expect(readSafe(chainId, safe)).rejects.toThrow('No contract at this address')
  await expect(checkedSafe(tx, safeTxHash(tx))).rejects.toThrow('No contract at this address')
  expect(codeReads).toBe(2)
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

test('opening a proposal reads its Safe without sending calldata. The wallet check still hashes the full transaction', async () => {
  config.rpc[chainId] = 'https://rpc.invalid'
  const tx: Tx = { chainId, safe, nonce: 7, to: target, value: '0', data: '0xdecafbadcafe', operation: 0 }
  const hash = safeTxHash(tx), sent: string[] = []
  intercept((_, init) => {
    const { id, method, params } = JSON.parse(String(init.body))
    if (method === 'eth_chainId') return Response.json({ jsonrpc: '2.0', id, result: toHex(chainId) })
    if (String(init.body).includes(tx.data.slice(2))) sent.push(decodeFunctionData({ abi: SAFE_ABI, data: params[0].data }).functionName)
    return rpc(init, '0x60', hash)
  })
  expect(await reviewSafe(tx, hash)).toEqual(state)
  expect(sent).toEqual([])
  expect(await checkedSafe(tx, hash)).toEqual(state)
  expect(sent).toEqual(['getTransactionHash'])
})

test('simulation never follows a redirect, switches providers or treats a malformed result as a verdict', async () => {
  const chain = CHAINS.find(c => c.rpcs.length > 1 && !config.rpc[c.id])!
  const tx: Tx = { chainId: chain.id, safe, nonce: 7, to: target, value: '0', data: '0xdecafbad', operation: 0 }
  const destinations: string[] = []
  const c = transactionClient(chain.id)
  let fail = true
  intercept((url, init) => {
    destinations.push(`${url.href} ${init.redirect}`)
    const { method, id } = JSON.parse(String(init.body))
    if (method === 'eth_getCode') return rpc(init)
    if (fail) return new Response(null, { status: 503 })
    return Response.json({ jsonrpc: '2.0', id, error: { code: 3, message: 'execution reverted', data: '0x' + '00'.repeat(192) } })
  })
  expect(await simulate(tx, c)).toMatchObject({ ok: false, definite: false })
  fail = false
  expect(await simulate(tx, c)).toMatchObject({ ok: false, definite: false })
  expect(destinations).toEqual(Array(3).fill(`${new URL(chain.rpcs[0]).href} error`))
})

test('the final safety check requires the expected chain and deployed MultiSendCallOnly code on every read', async () => {
  config.rpc[chainId] = 'https://rpc.invalid'
  expect(client(chainId).ccipRead).toBe(false)
  const to = '0x40A2aCCbd92BCA938b02010E17A5b8929b49130D'
  const tx: Tx = { chainId, safe, nonce: 7, to, value: '0', operation: 1, data: packMultiSend([{ to: target, value: 0n, data: '0xab' }]) }
  const hash = safeTxHash(tx), contracts = await Bun.file(new URL('fixtures/safe-contracts.json', import.meta.url)).json()
  let servedChain = chainId, code = contracts[to]
  intercept((_, init) => {
    const { id, method, params } = JSON.parse(String(init.body))
    if (method === 'eth_chainId') return Response.json({ jsonrpc: '2.0', id, result: toHex(servedChain) })
    return rpc(init, method === 'eth_getCode' && getAddress(params[0]) === to ? code : '0x60', hash)
  })
  expect(await checkedSafe(tx, hash)).toEqual(state)
  servedChain = chainId + 1
  await expect(checkedSafe(tx, hash)).rejects.toThrow('different chain')
  servedChain = chainId
  code = '0x60'
  await expect(checkedSafe(tx, hash)).rejects.toThrow('runtime code')
  code = '0x'
  await expect(checkedSafe(tx, hash)).rejects.toThrow('runtime code')
})

test('100 calls to one destination use one code probe, but every call is still in the simulation and hash check', async () => {
  config.rpc[chainId] = 'https://rpc.invalid'
  const calls: Call[] = Array.from({ length: 100 }, (_, i) => ({ to: target, value: 0n, data: toHex(i, { size: 4 }) }))
  const tx: Tx = { chainId, safe, nonce: 7, to: '0x40A2aCCbd92BCA938b02010E17A5b8929b49130D', value: '0', operation: 1, data: packMultiSend(calls) }
  const contracts = await Bun.file(new URL('fixtures/safe-contracts.json', import.meta.url)).json()
  const actions = calls.map(c => ({ ...c, kind: 'call' as const }))
  let probes = 0, missing = false
  const checks: string[] = []
  intercept((_, init) => {
    const { method, params } = JSON.parse(String(init.body))
    if (method === 'eth_getCode' && getAddress(params[0]) === tx.to) return rpc(init, contracts[tx.to])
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

test('a queued upload is cancelled when leaving the batch, including between proposal and confirmation', async () => {
  svc.config.gapMs = 0
  svc.config.service[chainId] = 'https://community.invalid'
  let here = true
  const tx: Tx = { chainId, safe, nonce: 7, to: target, value: '0', operation: 0, data: '0x' }
  const hash = safeTxHash(tx), sent: string[] = []
  intercept((url, init) => {
    sent.push(url.pathname)
    expect(init.redirect).toBe('error')
    expect(init.credentials).toBe('omit')
    expect(init.referrerPolicy).toBe('no-referrer')
    here = false
    return new Response(null, { status: 409 })
  })
  await expect(svc.submit(tx, hash, safe, '0x', false, () => here)).rejects.toThrow('active page')
  await expect(svc.propose(tx, hash, safe, '0x', () => here)).rejects.toThrow('active page')
  expect(sent).toEqual([`/api/v2/safes/${safe}/multisig-transactions/`])
})

test('a single hosted nonce listing finds our unsigned proposal or its absence, without promoting anyone else’s', async () => {
  svc.config.gapMs = 0
  const id = (chainId: number, value = '0') => safeTxHash({ chainId, safe, nonce: 7, to: target, value, operation: 0, data: '0x' })
  const hash = id(130), ours: svc.ServiceTx = { safe, to: target, value: '0', data: null, operation: 0, nonce: '7',
    safeTxHash: hash, trusted: false, isExecuted: false, confirmations: [], proposedByDelegate: null }
  const signed = { ...ours, value: '1', safeTxHash: id(130, '1'), trusted: true }
  const noise = { ...ours, value: '2', safeTxHash: id(130, '2') }
  const local = { ...ours, safeTxHash: id(chainId) }, localSigned = { ...signed, safeTxHash: id(chainId, '1') }
  const seen: URL[] = []
  let results = [ours, noise, signed], next: string | null = null
  intercept((url, init) => {
    seen.push(url)
    expect(new Headers(init.headers).has('content-type')).toBe(false)
    if (url.host === 'community.invalid') return Response.json(url.pathname.endsWith('/' + local.safeTxHash + '/') ? local : { results: [localSigned], next: null })
    if (url.pathname.endsWith('/' + hash + '/')) return Response.json(ours)
    return Response.json(url.searchParams.has('trusted') ? { results, next } : { results: [signed], next: null })
  })
  expect(await svc.atNonce(130, safe, 7, hash)).toEqual([ours, signed])
  expect(seen).toHaveLength(1)
  expect(seen[0].searchParams.get('trusted')).toBe('false')
  results = []
  expect(await svc.atNonce(130, safe, 7, hash)).toEqual([])
  expect(seen).toHaveLength(2)
  // More pages of unsigned proposals must never hide a signed one. Switch back to trusted + hash.
  results = [noise]; next = 'https://elsewhere.invalid/'
  expect(await svc.atNonce(130, safe, 7, hash)).toEqual([signed, ours])
  expect(seen).toHaveLength(5)
  expect(seen.every(u => u.host === 'api.safe.global')).toBe(true)
  expect(await svc.atNonce(130, safe, 7)).toEqual([signed])
  expect(seen[5].searchParams.has('trusted')).toBe(false)

  svc.config.service[chainId] = 'https://community.invalid/api/'
  expect(await svc.atNonce(chainId, safe, 7, local.safeTxHash)).toEqual([localSigned, local])
  expect(seen.slice(6).map(u => [u.host, u.searchParams.has('trusted')])).toEqual([
    ['community.invalid', false], ['community.invalid', false],
  ])
})
