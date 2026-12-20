// The README's screenshots: a Safe whose owners drifted apart across chains, brought back in sync.
// Runs the sandbox, drifts a few chains, then walks the app in headless Chrome and writes docs/*.png,
// each in light and dark. `bun run screenshots` builds first; CHROME=/path/to/chrome if it isn't in /Applications.
import { startChrome } from '../test/chrome'
import { createPublicClient, createWalletClient, getAddress, http, type Address } from 'viem'
import { decodeBatch, execData, normalizeSig, parseActions, prepareTarget, SAFE_ABI, safeTxHash, walletTypedData, type Tx } from '../src/safe'
import * as svc from '../src/service'
import { ACCOUNTS, INCOMING, OWNERS, startSandbox } from '../test/sandbox'

const root = decodeURIComponent(new URL('..', import.meta.url).pathname)
const sb = await startSandbox({ rps: 1000 })
const team = sb.team
svc.config.service = sb.settings.service; svc.config.gapMs = 0
sb.service.txs.clear() // no queued transactions: this story is only about owners

const sign = async (tx: Tx, o: (typeof OWNERS)[number]) => {
  const p = JSON.parse(walletTypedData(tx)); delete p.types.EIP712Domain
  return { owner: o.address, sig: normalizeSig(await o.signTypedData(p)) }
}
const signers = OWNERS.slice(3, 8) // never rotated out, on any chain
async function drift(chainId: number, actions: string) {
  const tx = (await prepareTarget({ chainId, safe: team }, parseActions(actions).actions, {})).tx!
  const w = createWalletClient({ account: ACCOUNTS[0], transport: http(sb.rpc[chainId]) })
  await w.sendTransaction({ to: team, data: execData(tx, await Promise.all(signers.map(o => sign(tx, o))), 5), chain: null })
}
// The sandbox already finished the rotation on Linea. Elsewhere it's half done, or something else changed.
await drift(8453, `swap ${OWNERS[2].address} ${INCOMING[0].address}`)
await drift(56, `remove ${OWNERS[0].address}`)
await drift(42161, 'threshold 4')
await drift(5000, `add ${ACCOUNTS[12].address}`)

const target = OWNERS.map(o => o.address).map(a => (a === OWNERS[2].address ? INCOMING[0].address : a === OWNERS[0].address ? INCOMING[1].address : a))
const draft = (owners: { from: Address; to: Address }[]) => ({ mode: 'owners', source: '', excluded: [], nonces: {}, safes: [team], threshold: 5, startedFrom: `1:${team}`, owners })
const cfg = {
  runId: String(Date.now()), rpcs: sb.rpc, settings: sb.settings, walletOnly: true, fast: true, link: '',
  accounts: ACCOUNTS.map(a => ({ address: a.address, label: a.address })),
  draft: draft(OWNERS.map(o => ({ from: o.address, to: target[OWNERS.indexOf(o)] }))),
}
// The sandbox wallet's box stays in the page (it picks the account) but out of the picture.
const hide = `<style>
  .sandbox-wallet { display: none !important }
  .footer, .sticky { position: static !important }
  *, *::before, *::after { transition: none !important; animation: none !important }
</style>`
// The local proxy isn't published on Sourcify. Serve its sandbox ABI and proxy route only to the screenshot browser.
const storage = await createPublicClient({ transport: http(sb.rpc[1]) }).getStorageAt({ address: team, slot: '0x0' })
if (!storage) throw new Error('Missing sandbox Safe implementation')
const singleton = getAddress('0x' + storage.slice(-40))
const server = Bun.serve({
  hostname: '127.0.0.1', port: 0,
  async fetch(req) {
    const url = new URL(req.url)
    if (url.pathname.startsWith('/server/v2/contract/')) {
      const [, , , , chainId, address] = url.pathname.split('/')
      const record = { chainId, address, match: 'exact_match', runtimeMatch: 'exact_match', creationMatch: 'exact_match' }
      if (address === team && url.searchParams.get('fields') === 'proxyResolution') {
        return Response.json({ ...record, proxyResolution: { isProxy: true, implementations: [{ address: singleton, name: 'GnosisSafeL2' }] } })
      }
      if (address === team || address === singleton) {
        return Response.json({ ...record, abi: address === team ? [] : SAFE_ABI, compilation: { name: address === team ? 'GnosisSafeProxy' : 'GnosisSafeL2' } })
      }
      return new Response(null, { status: 404 })
    }
    if (url.pathname === '/welcome') return new Response(Bun.file(`${root}dist/safe-sync.html`), { headers: { 'content-type': 'text/html' } })
    const boot = `window.__SANDBOX__=${JSON.stringify(cfg)};\n${await Bun.file(`${root}test/sandbox-wallet.js`).text()}`
    const html = (await Bun.file(`${root}dist/safe-sync.html`).text()).replace('<head>', () => `<head><script>${boot}</script>${hide}`)
    return new Response(html, { headers: { 'content-type': 'text/html' } })
  },
})
const app = server.url.toString()
const chrome = await startChrome(process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
const { cdp, js, go, until, click, confirmRpc, copied } = await chrome.page()
const width = 936
const as = (a: Address) => js(`const s = document.querySelector('html > div select'); s.value = ${JSON.stringify(a)}; s.dispatchEvent(new Event('change'))`)

/** The page from the top of the first `from` element to the bottom of the last `to` element, in both themes. */
async function shot(name: string, from: string, to = from) {
  // Chrome reserves the scrollbar gutter even when the capture hides the scrollbar.
  await js('document.documentElement.style.scrollbarGutter = "auto"; scrollTo(0, 0); await document.fonts.ready')
  const paint = () => js('await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))')
  await paint()
  const edge = (sel: string, side: 'top' | 'bottom', pick: 'min' | 'max') =>
    js(`return Math.${pick}(...[...document.querySelectorAll(${JSON.stringify(sel)})].map(e => e.getBoundingClientRect().${side} + scrollY))`)
  const top = Math.max(0, Math.floor(await edge(from, 'top', 'min')) - 16), bottom = Math.ceil(await edge(to, 'bottom', 'max')) + 16
  if (!Number.isFinite(bottom - top)) throw new Error(`Missing screenshot target for ${name}`)
  for (const theme of ['light', 'dark']) {
    await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] })
    await until(`document.documentElement.dataset.theme === '${theme}'`, 'theme')
    await paint()
    const { data } = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: top, width, height: bottom - top, scale: 1 } })
    await Bun.write(`${root}docs/${name}-${theme}.png`, Buffer.from(data, 'base64'))
  }
  console.log(`docs/${name}-{light,dark}.png`)
}
try {
  await cdp('Emulation.setScrollbarsHidden', { hidden: true })
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `
    const originalFetch = window.fetch.bind(window)
    window.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input, location.href)
      return originalFetch(url.origin === 'https://sourcify.dev' ? url.pathname + url.search : input, init)
    }
  ` })
  await cdp('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 2, mobile: false })

  await go(app + 'welcome')
  await shot('0-welcome', 'header', 'main')

  // 1. Open the comparison so a change of threshold is visible alongside owner changes.
  await go(app)
  await until(`document.querySelectorAll('.chips .pick').length >= 14 && !document.querySelector('.busy')`, 'the Safe on every chain')
  await js(`document.querySelector('.comparison summary').click()`)
  await until(`document.querySelectorAll('.delta').length === 5`, 'the five differences')
  await shot('1-drift', 'main')

  // 2. The owners every chain should end up with.
  await click('Continue with 14 Safes')
  await until(`document.querySelector('.owners')`, 'the owner editor')
  await shot('2-target', 'main')

  // 3. What each Safe needs to get there.
  await click('Review 14 Safes')
  await confirmRpc('Simulate')
  await until(`/ready to sign/.test(document.querySelector('main').innerText) && !document.querySelector('main .spin')`, 'the review')
  await until(`document.querySelector('.change .verified') && !document.querySelector('.undecoded, .busy')`, 'the local ABI responses')
  await shot('3-review', 'main')

  // 4. The signing link, three signatures in, as an owner who hasn't signed yet.
  await click('Copy signing link')
  const link: string = await copied()
  const txs = (await decodeBatch(link.split('#')[1])).txs
  const post = (o: (typeof OWNERS)[number], first: boolean) => Promise.all(txs.map(async tx => {
    const s = await sign(tx, o)
    await svc.submit(tx, safeTxHash(tx), s.owner, s.sig, !first)
  }))
  await post(OWNERS[3], true); await post(OWNERS[4], false); await post(OWNERS[6], false)
  await go(link)
  await click('Connect wallet'); await as(OWNERS[5].address)
  await until(`[...document.querySelectorAll('button')].some(b => /^Sign \\d/.test(b.textContent.trim())) && document.querySelectorAll('.count').length === ${txs.length} && !document.querySelector('.spin')`, 'the signing page')
  await shot('4-sign', '.card.batch', '.card.checklist')

  // Enough signatures: anyone executes.
  await post(OWNERS[5], false); await post(OWNERS[7], false)
  await go(link)
  await until(`[...document.querySelectorAll('button')].some(b => b.textContent.trim() === 'Queue all executions' && !b.disabled)`, 'Queue all executions')
  await click('Queue all executions')
  await confirmRpc('Execute')
  await until(`document.querySelector('.executed b')?.innerText === 'Executed all ${txs.length}'`, 'every execution')

  // 5. Afterwards: the same Safe, the same owners everywhere.
  await js(`localStorage.setItem('safesync:draft', ${JSON.stringify(JSON.stringify(draft(target.map(a => ({ from: a, to: a })))))})`)
  await go(app)
  await until(`document.querySelectorAll('.chips .pick').length >= 14 && !document.querySelector('.busy')`, 'the Safe on every chain')
  await until(`document.querySelector('.matched')`, 'matching owners and thresholds')
  await shot('5-synced', 'main')

  // 6. Proposers: the sandbox's keeper bot is missing on three chains, so it's marked to add there, and a new one everywhere.
  await as(OWNERS[3].address)
  await click('Continue with 14 Safes')
  await js(`document.querySelector('main a[href*="#proposers/"]').click()`)
  await until(`[...document.querySelectorAll('main button')].some(b => b.textContent.trim() === 'Add to 3')`, 'the proposers')
  await js(`[...document.querySelectorAll('main button')].find(b => b.textContent.trim() === 'Add to 3').click()
  for (const [label, v] of [['Proposer to add', '0xdF3e18d64BC6A983f673Ab319CCaE4f1a57C7097'], ['Its label', 'Deployer']]) {
    const i = document.querySelector(\`input[aria-label="\${label}"]\`); i.value = v; i.dispatchEvent(new Event('input'))
  }
  document.querySelector('input[aria-label="Its label"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))`)
  await until(`document.querySelector('.footer .primary')?.textContent.includes('Add 2 proposers')`, 'Add 2 proposers')
  await shot('6-proposers', 'main')
} finally {
  chrome.stop(); server.stop(true); sb.stop()
}
