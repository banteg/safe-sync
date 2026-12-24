import { DurableObject } from 'cloudflare:workers'
import { isAddress } from 'viem'
import { base64url, decodeBatch, reviewBatch, safeTxHash, sigOwner } from '../src/safe'
import { checkRoomId, roomId } from '../src/rooms'
import { MAX_SIGS } from '../src/sharing'

const WEEK = 7 * 24 * 60 * 60 * 1000
const reply = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

export class Room extends DurableObject {
  async create(batch, owners, salt) {
    const kv = this.ctx.storage.kv
    if (kv.get('expires')) return reply({}, 409)
    const proposal = reviewBatch(await decodeBatch(batch))
    if (proposal.signing !== 'link' || !Array.isArray(owners) || owners.length !== proposal.txs.length ||
        !owners.every(row => Array.isArray(row) && row.length && row.every(a => typeof a === 'string' && isAddress(a))) ||
        owners.flat().length > MAX_SIGS) return reply({}, 400)
    const rows = proposal.txs.map((tx, i) => ({ hash: safeTxHash(tx), owners: owners[i].map(a => a.toLowerCase()) }))
    const expires = Date.now() + WEEK
    if (kv.get('expires')) return reply({}, 409)
    kv.put('expires', expires)
    kv.put('proposal', { batch, salt, expires })
    rows.forEach((row, i) => kv.put('row:' + i, row))
    kv.put('revision', 0)
    await this.ctx.storage.setAlarm(expires)
    return reply({ salt })
  }

  async alarm() {
    await this.ctx.storage.deleteAll()
  }

  async access(action, { since, row, sig }) {
    const kv = this.ctx.storage.kv
    const active = () => kv.get('expires') > Date.now()
    if (!active()) return reply({}, 404)
    if (action === 'open') return reply(kv.get('proposal'))
    if (action === 'read') {
      const end = kv.get('revision')
      if (!Number.isInteger(since) || since < 0 || since > end) return reply({}, 400)
      const proofs = []
      for (let i = since; i < end; i++) proofs.push(kv.get('proof:' + i))
      return reply({ proofs })
    }
    const target = Number.isInteger(row) && kv.get('row:' + row)
    if (!target || typeof sig !== 'string' || sig.length !== 132) return reply({}, 400)
    const owner = await sigOwner(target.hash, sig).catch(() => undefined)
    if (!owner || !target.owners.includes(owner.toLowerCase())) return reply({}, 403)
    // No awaits between the expiry/duplicate checks and the writes. Retries and
    // parallel signers get one append per (row, recovered owner).
    if (!active()) return reply({}, 404)
    const slot = 'signed:' + row + ':' + owner.toLowerCase()
    if (!kv.get(slot)) {
      const next = kv.get('revision')
      kv.put(slot, true)
      kv.put('proof:' + next, [row, sig])
      kv.put('revision', next + 1)
    }
    return reply({ ok: true })
  }
}

async function api(req, env, action) {
  if (req.method !== 'POST' || req.headers.get('Content-Type') !== 'application/json') return reply({}, 400)
  const create = action === 'create'
  const length = Number(req.headers.get('Content-Length'))
  if (!length || length > (create ? 1200000 : 512)) return reply({}, 413)
  const limiter = create ? env.CREATE_LIMIT : env.REQUEST_LIMIT
  if (!(await limiter.limit({ key: req.headers.get('CF-Connecting-IP') || 'local' })).success) return reply({}, 429)
  const body = await req.json()
  if (create) {
    const salt = base64url(crypto.getRandomValues(new Uint8Array(32)))
    const id = roomId(salt, body.batch)
    return env.ROOMS.getByName(id).create(body.batch, body.owners, salt)
  }
  if (typeof body.id !== 'string') return reply({}, 400)
  checkRoomId(body.id)
  return env.ROOMS.getByName(body.id).access(action, body)
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url)
    const route = /^\/api\/rooms\/(create|open|read|sign)$/.exec(url.pathname)
    if (route) {
      try { return await api(req, env, route[1]) } catch { return reply({}, 400) }
    }
    if (url.pathname === '/llms.txt') return env.ASSETS.fetch(req)
    if (!['/', '/safe-sync.html'].includes(url.pathname)) return reply({}, 404)
    url.pathname = '/safe-sync.html'
    const asset = await env.ASSETS.fetch(url)
    const page = new Response(asset.body, asset)
    page.headers.set('Content-Security-Policy', "frame-ancestors 'none'")
    page.headers.set('X-Frame-Options', 'DENY')
    page.headers.set('X-Content-Type-Options', 'nosniff')
    page.headers.set('Referrer-Policy', 'no-referrer')
    return new HTMLRewriter().on('head', {
      element(head) { head.append('<meta name="safe-sync-rooms" content="1">', { html: true }) },
    }).transform(page)
  },
}
