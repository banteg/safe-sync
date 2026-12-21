// Display only. Every transaction keeps its original bytes, nonce, hash and independently verified sources.
import { allSteps, SAFE_ABI, SENTINEL, type Step, type Tx } from './safe'

/** Format only an independently decoded self-call with the Safe's exact argument names and types. */
export function ownerChange(s: Step, safe?: string) {
  if (!s.from || s.target.toLowerCase() !== safe?.toLowerCase() || s.op !== 0 || s.value || s.nested || s.nestedError ||
      s.predictedAddress || s.allowFailure !== undefined || s.mutability !== 'nonpayable') return
  const name = s.fn
  if (name !== 'swapOwner' && name !== 'removeOwner' && name !== 'addOwnerWithThreshold' && name !== 'changeThreshold') return
  const abi = SAFE_ABI.find(f => f.name === name)
  if (abi && abi.inputs.length === s.args.length &&
      abi.inputs.every((p, i) => p.name === s.args[i].name && p.type === s.args[i].param.type)) return name
}

/** Only the previous owner in a verified Safe self-call uses this address as a list marker. */
export function startsOwnerList(s: Step, safe?: string) {
  if (s.args[0]?.value !== SENTINEL) return false
  const name = ownerChange(s, safe)
  return name === 'swapOwner' || name === 'removeOwner'
}

// Different implementations can supply the same verified interpretation. Compare every argument's name,
// type (including tuple components) and exact value. An unresolved call cannot inherit another's evidence.
function meaning(s: Step, safe?: string): unknown {
  return [s.target, s.op, s.value, s.data, s.fn, s.mutability, s.args, !!s.from, s.look?.state, s.look?.why, ownerChange(s, safe), startsOwnerList(s, safe),
    s.allowFailure, s.predictedAddress, s.nestedError, s.nested?.index, s.nested?.calls.map(child => meaning(child))]
}

export type Review = { list: Step[]; payload: string; key: string; complete: boolean; unresolved: number; pending: number }
export function reviewKeys(tx: Tx, list: Step[]): Review {
  const payload = JSON.stringify([tx.operation, tx.to, tx.value, tx.data])
  const key = payload + '\n' + JSON.stringify(list.map(s => meaning(s, tx.safe)), (_, v) => typeof v === 'bigint' ? v.toString() : v)
  let unresolved = 0, pending = 0
  for (const s of allSteps(list)) {
    if (s.look?.state === 'idle' || s.look?.state === 'loading') pending++
    else if (s.nestedError || !s.from && s.data !== '0x') unresolved++
  }
  return { list, key, payload, complete: !unresolved && !pending, unresolved, pending }
}

export type Difference = { index: number; arg: number; variants: { txs: Tx[]; step: Step }[] }
type Group = { txs: Tx[]; list: Step[]; conflict: boolean; difference?: Difference }

// Only align flat calls with verified data. A call with no data is already fully described by its fields.
// The wrapper, every position, operation, target, native value, argument meaning and owner annotation must agree.
function sequence(tx: Tx, list: Step[]) {
  if (!list.length || list.some(s => (!s.from && s.data !== '0x') || s.op || s.nested || s.nestedError || s.predictedAddress || s.allowFailure !== undefined)) return
  return JSON.stringify([tx.operation, tx.to, tx.value, list.map(s => [
    s.target, s.value.toString(), s.data.slice(0, 10), s.fn, s.mutability, s.args.map(a => [a.name, a.param]),
    ownerChange(s, tx.safe), startsOwnerList(s, tx.safe),
  ])])
}

// Each argument has already been decoded and checked against its canonical encoding. Compare exact bytes
// everywhere except one changed call, then require a single scalar difference in that call's full inputs.
function aligned(groups: Group[]): Group | undefined {
  if (groups.length < 2) return
  const first = groups[0]
  const changed = first.list.map((s, i) => groups.some(g => g.list[i].data !== s.data))
  const index = changed.indexOf(true)
  if (index < 0 || changed.lastIndexOf(true) !== index) return
  const step = first.list[index]
  if (first.list.some((s, i) => i !== index && s.target === step.target && s.data.slice(0, 10) === step.data.slice(0, 10))) return
  const variants = groups.map(g => ({ txs: g.txs, step: g.list[index] }))
  const different = step.args.map((a, i) => variants.some(v => v.step.args[i].value !== a.value))
  const arg = different.indexOf(true)
  if (arg < 0 || different.lastIndexOf(true) !== arg) return
  const { name, param } = step.args[arg]
  if (name === 'prevOwner' || !/^(?:u?int\d*|address|bool|bytes\d+)$/.test(param.type)) return
  return { ...first, txs: groups.flatMap(g => g.txs), difference: { index, arg, variants } }
}

/** Raw groups only the exact outer payload, including the MultiSend envelope. Decoded groups must also agree
 * on interpretation. Distinct transactions can share a display while keeping separate verification details. */
export function groupReviews(txs: Tx[], reviews: Review[], raw: boolean): Group[] {
  const groups = new Map<string, { txs: Tx[]; review: Review }>()
  const interpretations = new Map<string, string>(), conflicts = new Set<string>()
  for (const [i, tx] of txs.entries()) {
    const review = reviews[i], { payload, key, complete } = review
    if (complete) {
      if (interpretations.has(payload) && interpretations.get(payload) !== key) conflicts.add(payload)
      interpretations.set(payload, key)
    }
    const id = raw ? payload : key, group = groups.get(id)
    if (group) group.txs.push(tx)
    else groups.set(id, { txs: [tx], review })
  }
  const exact: Group[] = [], candidates = new Map<string, Group[]>()
  for (const { txs, review } of groups.values()) {
    const group = { txs, list: review.list, conflict: conflicts.has(review.payload) }
    exact.push(group)
    if (raw || groups.size < 2 || group.conflict || !review.complete) continue
    const signature = sequence(txs[0], group.list)
    if (!signature) continue
    if (!candidates.has(signature)) candidates.set(signature, [])
    candidates.get(signature)!.push(group)
  }
  if (!candidates.size) return exact
  const order = new Map(txs.map((tx, index) => [tx, index]))
  const merged = new Map<Group, Group[]>()
  for (const candidatesForSequence of candidates.values()) {
    const single = aligned(candidatesForSequence)
    if (!single) continue
    single.txs.sort((a, b) => order.get(a)! - order.get(b)!)
    candidatesForSequence.forEach((group, i) => merged.set(group, i ? [] : [single]))
  }
  return exact.flatMap(g => merged.get(g) ?? [g])
}
