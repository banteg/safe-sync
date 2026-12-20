// Safe Transaction Service client. It is the shared state between signers: proposals and
// confirmations land where Safe{Wallet} also sees them. Calls go straight from the browser
// (CORS is open; no key needed) through one throttled queue that stays under the rate limit.
import type { Address, Hex } from 'viem'
import { chainOf, checkServiceTx, sigOwner, ZERO, type Queued, type Tx } from './safe'

// allowed: asked before every request. The app answers no while a batch that keeps its signatures off the service is open.
export const config = { service: {} as Record<number, string>, apiKey: '', gapMs: 1000, allowed: () => true }

export function serviceUrl(chainId: number): string | undefined {
  if (config.service[chainId]) return config.service[chainId].replace(/\/+$/, '').replace(/\/api$/, '')
  return chainOf(chainId)?.service?.url
}

// Safe allows 2 req/s per IP without a key, 5 req/s per account with one, but teammates behind one network or
// sharing one key share that budget. So each browser stays at 1 req/s (gapMs), 2.5 with a key, and backs off on 429.
// Each service host has its own pace: a community-run service doesn't wait behind Safe's.
const paces = new Map<string, { last: number; queue: Promise<unknown> }>()
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
function slot(host: string, gap: number): Promise<void> {
  const p = paces.get(host) ?? { last: 0, queue: Promise.resolve() }
  paces.set(host, p)
  const next = p.queue.then(async () => {
    const delay = p.last + gap - Date.now()
    if (delay > 0) await sleep(delay)
    p.last = Date.now()
  })
  p.queue = next
  return next
}

async function api(chainId: number, path: string, body?: unknown, method = body ? 'POST' : 'GET', current?: () => boolean): Promise<Response> {
  const base = serviceUrl(chainId)
  if (!base) throw new Error('No Safe Transaction Service for this chain')
  const url = new URL(base), host = url.host, keyed = !!config.apiKey && url.origin === 'https://api.safe.global'
  for (let attempt = 0; ; attempt++) {
    if (!config.allowed()) throw new Error('The Safe service is off for this batch')
    await slot(host, keyed ? config.gapMs * 0.4 : config.gapMs)
    // Asked again on every attempt, after the wait: a retry never goes out once the page has moved to such a batch.
    if (!config.allowed()) throw new Error('The Safe service is off for this batch')
    if ((current && !current()) || serviceUrl(chainId) !== base) throw new Error('The request no longer matches the active page or settings')
    // A JSON content type on a bodyless GET needlessly turns a public read into a CORS preflight too.
    const headers: Record<string, string> = {}
    if (body) headers['content-type'] = 'application/json'
    if (keyed) headers.authorization = `Bearer ${config.apiKey}`
    const res = await fetch(`${base}/api${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined,
      credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', cache: 'no-store' })
    if ((res.status === 429 || res.status >= 500) && attempt < 4) {
      if ((await res.clone().text()).includes('Monthly quota')) return res
      await sleep(Number(res.headers.get('retry-after')) * 1000 || 1000 * 2 ** attempt)
      continue
    }
    return res
  }
}

async function fail(res: Response): Promise<never> {
  const t = await res.text()
  throw new Error(`Safe service ${res.status}: ${t.slice(0, 300)}`)
}

async function readPage<T>(chainId: number, path: string, offset: number): Promise<{ results: T[]; next: string | null }> {
  const res = await api(chainId, `${path}&offset=${offset}`)
  if (!res.ok) await fail(res)
  return res.json()
}

/** Read every page without trusting a service-supplied URL as a new request destination. */
async function list<T>(chainId: number, path: string): Promise<T[]> {
  const results: T[] = []
  for (let offset = 0; ; ) {
    const page = await readPage<T>(chainId, path, offset)
    results.push(...page.results)
    if (!page.next) return results
    if (!page.results.length) throw new Error('Safe service returned an empty page with more results')
    offset += page.results.length
  }
}

export type ServiceTx = Parameters<typeof checkServiceTx>[2] & {
  nonce: string; isExecuted: boolean; isSuccessful?: boolean | null; transactionHash?: Hex | null
  trusted: boolean; proposedByDelegate: Address | null; confirmations: { owner: Address; signature: Hex }[]
}

/** Check the signature itself before using a confirmation, even in a preview of the queue. The caller
 * intersects these unique signers with the Safe's current owners. */
export async function verifiedConfirmations(t: ServiceTx) {
  const confirmed = new Map<string, { owner: Address; sig: Hex }>()
  for (const c of t.confirmations ?? []) {
    if (typeof c?.owner !== 'string') continue
    const key = c.owner.toLowerCase()
    if (confirmed.has(key)) continue
    const owner = await sigOwner(t.safeTxHash, c.signature).catch(() => undefined)
    if (owner && owner.toLowerCase() === key) confirmed.set(key, { owner, sig: c.signature })
  }
  return confirmed
}

export async function getTx(chainId: number, hash: Hex): Promise<ServiceTx | null> {
  const res = await api(chainId, `/v2/multisig-transactions/${hash}/`)
  if (res.status === 404) return null
  if (!res.ok) await fail(res)
  const t: ServiceTx = await res.json()
  checkServiceTx(chainId, hash, t)
  return t
}

/** Trusted transactions at this nonce, plus our exact proposal if requested, even if unsigned. */
export async function atNonce(chainId: number, safe: Address, nonce: number, include?: Hex): Promise<ServiceTx[]> {
  const verify = (rows: ServiceTx[]) => {
    for (const t of rows) {
      if (t.safe.toLowerCase() !== safe.toLowerCase() || Number(t.nonce) !== nonce) throw new Error('Safe API returned another Safe or nonce')
      checkServiceTx(chainId, t.safeTxHash, t)
    }
    return rows
  }
  const path = `/v2/safes/${safe}/multisig-transactions/?nonce=${nonce}&limit=20`
  const base = serviceUrl(chainId), hash = include?.toLowerCase()
  const ours = (t: ServiceTx) => t.safeTxHash.toLowerCase() === hash
  // Safe's v2 trusted=false removes the default filter. One complete page answers both questions,
  // including when nothing has been proposed yet. Never page through unsigned noise to find signatures.
  if (include && base && new URL(base).host === 'api.safe.global') {
    const page = await readPage<ServiceTx>(chainId, `${path}&trusted=false`, 0)
    if (page.next === null && page.results.every(t => typeof t.trusted === 'boolean')) {
      return verify(page.results.filter(t => t.trusted || t.isExecuted || ours(t)))
    }
  }
  // Community services can differ in their filters. Keep the trusted listing and direct lookup there.
  const trusted = await list<ServiceTx>(chainId, path)
  if (include && !trusted.some(ours)) {
    const tx = await getTx(chainId, include)
    if (tx && ours(tx)) trusted.push(tx)
  }
  return verify(trusted)
}

/**
 * Other not-yet-executed transactions queued at or after `nonce`: trusted ones only (the service's default), since anyone
 * can post an unsigned proposal. They decide the nonce of a new transaction (pickNonce), and the proposer sees what each
 * one does and who signed it before choosing to replace it.
 */
export async function queued(chainId: number, safe: Address, nonce: number): Promise<Queued[]> {
  const rows = await list<ServiceTx>(chainId, `/v2/safes/${safe}/multisig-transactions/?executed=false&nonce__gte=${nonce}&limit=50`)
  return Promise.all(rows.map(async t => {
    if (t.safe.toLowerCase() !== safe.toLowerCase() || Number(t.nonce) < nonce) throw new Error('Safe API returned another Safe or nonce')
    const tx = checkServiceTx(chainId, t.safeTxHash, t)
    const signers = [...(await verifiedConfirmations(t)).values()].map(c => c.owner)
    // Compare the actual call across Safes. Service proposals can also carry gas and refund fields.
    const payload = JSON.stringify([tx.operation, tx.to, tx.value, tx.data, String(t.safeTxGas ?? 0),
      String(t.baseGas ?? 0), String(t.gasPrice ?? 0), t.gasToken ?? ZERO, t.refundReceiver ?? ZERO]).toLowerCase()
    return { ...tx, safeTxHash: t.safeTxHash, payload, signers }
  }))
}

const proposal = (tx: Tx, hash: Hex, sender: Address, signature: Hex, current?: () => boolean) => api(tx.chainId, `/v2/safes/${tx.safe}/multisig-transactions/`, {
  to: tx.to, value: tx.value, data: tx.data === '0x' ? null : tx.data, operation: tx.operation,
  safeTxGas: '0', baseGas: '0', gasPrice: '0', gasToken: ZERO, refundReceiver: ZERO, nonce: String(tx.nonce),
  contractTransactionHash: hash, sender, signature, origin: JSON.stringify({ name: 'Safe Sync' }),
}, 'POST', current)

/** Posts one signature: proposes the transaction if nobody has yet, otherwise adds a confirmation. */
export async function submit(tx: Tx, hash: Hex, owner: Address, signature: Hex, proposed: boolean, current?: () => boolean): Promise<void> {
  const confirm = () => api(tx.chainId, `/v1/multisig-transactions/${hash}/confirmations/`, { signature }, 'POST', current)
  const propose = () => proposal(tx, hash, owner, signature, current)
  let res = await (proposed ? confirm() : propose())
  // Someone else proposed (or the proposal vanished) in the meantime: try the other route once.
  if (!res.ok && res.status < 500) res = await (proposed ? propose() : confirm())
  if (!res.ok) await fail(res)
}

/** Proposes as a proposer (a Safe{Wallet} delegate): its signature makes the proposal trusted, but isn't a confirmation. */
export async function propose(tx: Tx, hash: Hex, delegate: Address, signature: Hex, current?: () => boolean): Promise<void> {
  const res = await proposal(tx, hash, delegate, signature, current)
  if (!res.ok) await fail(res)
}

/** One owner naming `delegate` a proposer: for one Safe, or (safe null) every Safe the delegator owns. */
export type Delegation = { safe: Address | null; delegate: Address; delegator: Address; label: string; expiryDate: string | null }

/** Every delegation naming `delegate` on this chain, expired ones included (the service lists those too). */
export async function delegations(chainId: number, delegate: Address): Promise<Delegation[]> {
  return list<Delegation>(chainId, `/v2/delegates/?delegate=${delegate}&limit=100`)
}

/** The proposers named for this one Safe, as Safe{Wallet} lists them: expired ones and a former owner's included. */
export async function proposers(chainId: number, safe: Address): Promise<Delegation[]> {
  return list<Delegation>(chainId, `/v2/delegates/?safe=${safe}&limit=100`)
}

/** `delegator`, an owner, names `delegate` a proposer of `safe` (again with the same delegator: just a new label). */
export async function addProposer(chainId: number, p: { safe: Address; delegate: Address; delegator: Address; label: string; signature: Hex }, current?: () => boolean): Promise<void> {
  const res = await api(chainId, '/v2/delegates/', p, 'POST', current)
  if (!res.ok) await fail(res)
}

/** Ends what `delegator` named: signed by that delegator or by the proposer itself. One already gone is fine. */
export async function removeProposer(chainId: number, p: { safe: Address; delegate: Address; delegator: Address; signature: Hex }, current?: () => boolean): Promise<void> {
  const res = await api(chainId, `/v2/delegates/${p.delegate}/`, { safe: p.safe, delegator: p.delegator, signature: p.signature }, 'DELETE', current)
  if (!res.ok && res.status !== 404) await fail(res)
}
