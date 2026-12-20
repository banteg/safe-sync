// CHROME=... bun scripts/benchmark.ts [runs]. Run the built page in fresh browser contexts against the 14 local
// sandbox chains, with real Safe reads and signatures. Only Sourcify is stubbed, with the same ABI on each chain.
import { gzipSync } from 'node:zlib'
import { encodeFunctionData } from 'viem'
import { build } from './build'
import { encodeBatch, packMultiSend, readSafe, SAFE_ABI, safeTxHash, type Batch } from '../src/safe'
import { encodeSigs } from '../src/sharing'
import { startChrome } from '../test/chrome'
import { CHAIN_IDS, OWNERS, startSandbox } from '../test/sandbox'

const runs = Number(process.argv[2] ?? 3)
if (!process.env.CHROME || !Number.isSafeInteger(runs) || runs < 1) throw new Error('Set CHROME and supply a positive run count')
const html = await build()
console.log(`HTML ${Buffer.byteLength(html)} bytes, gzip ${gzipSync(html).length} bytes`)
const sb = await startSandbox({ rps: 1000 })
const cfg = { rpcs: sb.rpc, settings: sb.settings, fast: true }
const boot = `
  window.__SANDBOX__ = ${JSON.stringify(cfg)}
  const send = window.fetch
  let lookups = 0, rpc = 0
  window.fetch = async (url, init) => {
    if (!String(url).startsWith('https://sourcify.dev/')) { rpc++; return send(url, init) }
    lookups++
    const [chainId, address] = new URL(url).pathname.split('/').slice(-2)
    return Response.json({ chainId, address, abi: ${JSON.stringify(SAFE_ABI)}, runtimeMatch: 'exact_match' })
  }
  const ready = new MutationObserver(() => {
    const counts = document.querySelectorAll('tbody .count')
    if (counts.length !== ${CHAIN_IDS.length} || [...counts].some(c => c.textContent.trim() !== '1/5')
      || document.querySelectorAll('.review-calls .change').length !== 1
      || !document.querySelector('.calls .verified') || document.querySelector('.calls .busy')) return
    window.result = { ready: performance.now(), lookups, rpc }
    ready.disconnect()
  })
  ready.observe(document, { childList: true, subtree: true, characterData: true, attributes: true })
`
const page = html.replace('<head>', () => `<head><script>${boot}</script>`)
const server = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: () => new Response(page, { headers: { 'content-type': 'text/html' } }) })
const median = (xs: number[]) => {
  xs.sort((a, b) => a - b)
  const mid = Math.floor(xs.length / 2)
  return (xs.length % 2 ? xs[mid] : (xs[mid - 1] + xs[mid]) / 2).toFixed(1)
}
let browser: Awaited<ReturnType<typeof startChrome>> | undefined
try {
  browser = await startChrome(process.env.CHROME)
  const states = await Promise.all(CHAIN_IDS.map(id => readSafe(id, sb.team)))
  for (const calls of [2, 100]) {
    const data = packMultiSend(Array.from({ length: calls }, (_, i) => ({
      to: sb.team, value: 0n, data: encodeFunctionData({ abi: SAFE_ABI, functionName: 'changeThreshold', args: [BigInt(1 + i % 9)] }),
    })))
    const batch: Batch = { title: 'Local benchmark', signing: 'link', labels: {}, created: Date.now(), src: null,
      txs: CHAIN_IDS.map((chainId, i) => ({ chainId, safe: sb.team, nonce: states[i].nonce, operation: 1, to: '0x40A2aCCbd92BCA938b02010E17A5b8929b49130D', data, value: '0' })) }
    const signer = OWNERS[1]
    const proofs = await Promise.all(batch.txs.map(async (tx, i) => ({ i, owner: signer.address, sig: await signer.sign!({ hash: safeTxHash(tx) }) })))
    const url = `${server.url}#${await encodeBatch(batch)}.${encodeSigs(batch, proofs)}`
    const loads: number[] = [], toggles: number[] = []
    for (let run = 1; run <= runs; run++) {
      const p = await browser.page()
      await p.go(url)
      await p.click('Decode with Sourcify')
      await p.until('window.result', 'the verified calls and every signature count', 120_000)
      const result = await p.js(`
        const times = []
        for (let i = 0; i < 11; i++) {
          const start = performance.now()
          document.querySelector('button[aria-label="Add signatures"]').click()
          await Promise.resolve()
          if (!!document.querySelector('.signature-input') !== (i % 2 === 0)) throw Error('Missed interaction')
          document.body.getBoundingClientRect()
          times.push(performance.now() - start)
        }
        return { ...window.result, toggle: times.sort((a, b) => a - b)[5] }
      `)
      if (result.lookups !== CHAIN_IDS.length) throw new Error(`Expected one ABI lookup per chain, got ${result.lookups}`)
      loads.push(result.ready); toggles.push(result.toggle)
      console.log(`${calls} calls × ${CHAIN_IDS.length} Safes, run ${run}   ready ${result.ready.toFixed(1)} ms   toggle ${result.toggle.toFixed(1)} ms   ${result.rpc} RPCs`)
      await p.cdp('Page.close')
    }
    console.log(`Median   ready ${median(loads)} ms   toggle ${median(toggles)} ms`)
  }
} finally { browser?.stop(); server.stop(true); sb.stop() }
