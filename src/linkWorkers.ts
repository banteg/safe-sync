import type { Batch, compressV3, compressV4 } from './safe'
import { COMPACT_LIMIT } from './linkBytes'

// Named wrapper supplied by scripts/build.ts. Only the app's own compiled
// function becomes worker code. Transaction bytes travel via postMessage.
declare function safeSyncBundle(): void

export type EncodingPair = [ReturnType<typeof compressV3>, ReturnType<typeof compressV4>]
const MIN_BYTES = 4096
const IDLE_MS = 60_000, JOB_MS = 2000

type Pool = {
  workers: Worker[]
  ready: number
  url?: string
  cancel?: () => void
  timer?: ReturnType<typeof setTimeout>
}
let pool: Pool | undefined

function releaseSource(p: Pool) {
  if (p.url) URL.revokeObjectURL(p.url)
  p.url = undefined
}

function stop(p: Pool) {
  if (pool !== p) return
  pool = undefined
  clearTimeout(p.timer)
  releaseSource(p)
  for (const worker of p.workers) {
    worker.onmessage = null
    worker.terminate()
  }
  p.cancel?.()
}

function expire(p: Pool, ms: number) {
  clearTimeout(p.timer)
  p.timer = setTimeout(() => stop(p), ms)
}

function eligible(data: string) {
  const bytes = (data.length - 2) / 2
  return bytes >= MIN_BYTES && bytes <= COMPACT_LIMIT
}

/** Start during the Safe checks for large drafts. Never wait for startup. */
export function warmLinkWorkers(data: string) {
  if (pool || !eligible(data) || typeof safeSyncBundle !== 'function') return
  const p: Pool = { workers: [], ready: 0 }
  pool = p
  try {
    if (typeof Worker === 'undefined' || !(navigator.hardwareConcurrency >= 2)) return stop(p)
    const source = '(' + safeSyncBundle.toString() + ')()'
    p.url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }))
    for (let i = 0; i < 2; i++) {
      const worker = new Worker(p.url, { type: 'module' })
      p.workers.push(worker)
      worker.onerror = worker.onmessageerror = () => stop(p)
      worker.onmessage = event => {
        if (event.data !== 'ready') return stop(p)
        worker.onmessage = null
        if (++p.ready === 2) releaseSource(p)
      }
    }
    expire(p, IDLE_MS)
  } catch { stop(p) }
}

/** Run at most one pair of trials. On startup, overlap, timeout or failure,
 * use the same local code. No partial result participates in selection. */
export function parallelEncodings(batch: Batch): Promise<EncodingPair | undefined> | undefined {
  const p = pool
  if (!p || p.ready !== 2 || p.cancel || batch.txs.length !== 1) return
  if (!eligible(batch.txs[0].data) || batch.title || batch.src !== null || Object.keys(batch.labels).length) return
  return new Promise(resolve => {
    p.cancel = () => resolve(undefined)
    expire(p, JOB_MS)
    const [v3, v4] = p.workers
    const run = <T>(worker: Worker, version: 3 | 4) => new Promise<T>(done => {
      worker.onmessage = ({ data }) => {
        worker.onmessage = null
        done(data)
      }
      worker.postMessage({ version, batch })
    })
    Promise.all([run<EncodingPair[0]>(v3, 3), run<EncodingPair[1]>(v4, 4)]).then(([shared, compact]) => {
      if (pool !== p) return
      // Near the byte limit neither v4 frame may fit. An explicit empty
      // result is valid and leaves the verified v3 candidates in contention.
      if (typeof shared?.packed !== 'string' || !(shared.baseline instanceof Uint8Array) ||
        !compact || !('compact' in compact) || !('array' in compact) ||
        (compact.compact !== undefined && typeof compact.compact !== 'string') ||
        (compact.array !== undefined && typeof compact.array !== 'string')) return stop(p)
      p.cancel = undefined
      expire(p, IDLE_MS)
      resolve([shared, compact])
    }).catch(() => stop(p))
  })
}
