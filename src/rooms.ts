// A room is an optional transport for an ordinary private signing batch. Commit to the
// exact compressed bytes, independently of the mutable list of signatures.
import { concatBytes, keccak256, type Hex } from 'viem'
import { base64url, MAX_LINK, unbase64url } from './safe'
import { MAX_SIGS } from './sharing'

export const ROOM = 'r/'
export type RoomProof = [number, Hex]

export function roomId(salt: string, batch: string) {
  const nonce = unbase64url(salt, 43)
  if (nonce.length !== 32) throw new Error('Invalid room salt')
  const bytes = concatBytes([nonce, unbase64url(batch, MAX_LINK)])
  return base64url(keccak256(bytes, 'bytes').slice(0, 16))
}

export function checkRoomId(id: string) {
  if (!/^[A-Za-z0-9_-]{21}[AQgw]$/.test(id)) throw new Error('Invalid room ID')
}

export class ClosedRoom extends Error {}

async function request(action: string, body: object) {
  // Keep the bearer ID out of request URLs and access logs, even on reads.
  const response = await fetch('/api/rooms/' + action, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    cache: 'no-store', credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(15000),
  })
  if (response.status === 404) throw new ClosedRoom('Room expired or missing.')
  if (response.status === 429) throw new Error('Too many requests. Try again shortly.')
  if (response.status === 403) throw new Error('Signer missing from the room’s original owners.')
  if (response.status === 413) throw new Error('Batch too large for a room.')
  if (!response.ok) throw new Error('Room request failed.')
  return response.json()
}

export async function createRoom(batch: string, owners: string[][]) {
  const { salt } = await request('create', { batch, owners })
  return roomId(salt, batch)
}

export async function openRoom(id: string) {
  checkRoomId(id)
  const { salt, batch, expires } = await request('open', { id })
  if (typeof batch !== 'string' || typeof salt !== 'string' || roomId(salt, batch) !== id ||
    !Number.isSafeInteger(expires)) throw new Error('Room does not match this link.')
  return { id, batch, expires }
}

export async function roomUpdates(id: string, since: number): Promise<RoomProof[]> {
  const { proofs } = await request('read', { id, since })
  if (!Array.isArray(proofs) || proofs.length + since > MAX_SIGS ||
    !proofs.every(p => Array.isArray(p) && p.length === 2 && Number.isInteger(p[0]) &&
      typeof p[1] === 'string' && /^0x[0-9a-fA-F]{130}$/.test(p[1]))) throw new Error('Invalid room update.')
  return proofs as RoomProof[]
}

export async function submitProof(id: string, [row, sig]: RoomProof) {
  await request('sign', { id, row, sig })
}
