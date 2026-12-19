// Layout, focus and recovery in the built page. A real Safe on three isolated local chains, no remote services.
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { createWalletClient, http, publicActions } from 'viem'
import { build } from '../scripts/build'
import { execData, normalizeSig, parseActions, prepareTarget, walletTypedData } from '../src/safe'
import { startChrome, type Page } from './chrome'
import { ACCOUNTS, SIMPLE_CHAIN_IDS, startSandbox, type Sandbox } from './sandbox'

const enabled = !!Bun.which('anvil') && !!process.env.CHROME && await Bun.file(process.env.CHROME).exists()
const ui = test.skipIf(!enabled)
let sb: Sandbox, chrome: Awaited<ReturnType<typeof startChrome>>, server: ReturnType<typeof Bun.serve>, app: string

beforeAll(async () => {
  if (!enabled) return
  sb = await startSandbox({ simple: true, rps: 1000 })
  // Same owners everywhere. Only the last threshold differs.
  const chainId = SIMPLE_CHAIN_IDS[2]
  const tx = (await prepareTarget({ chainId, safe: sb.team }, parseActions('threshold 1').actions, {})).tx!
  const payload = JSON.parse(walletTypedData(tx)); delete payload.types.EIP712Domain
  const sigs = await Promise.all(ACCOUNTS.slice(0, 2).map(async o => ({ owner: o.address, sig: normalizeSig(await o.signTypedData(payload)) })))
  const w = createWalletClient({ account: ACCOUNTS[0], transport: http(sb.rpc[chainId]) }).extend(publicActions)
  await w.waitForTransactionReceipt({ hash: await w.sendTransaction({ to: sb.team, data: execData(tx, sigs, 2), chain: null }) })
  const cfg = {
    runId: String(Date.now()), rpcs: sb.rpc, settings: sb.settings, walletOnly: true, fast: true,
    accounts: ACCOUNTS.map(a => ({ address: a.address, label: 'Test' })),
    draft: { ...sb.draft, signing: 'link' },
  }
  const boot = `window.__SANDBOX__=${JSON.stringify(cfg)};\n${await Bun.file(new URL('sandbox-wallet.js', import.meta.url)).text()}`
  const html = (await build()).replace('<head>', () => `<head><script>${boot}</script>`)
  server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response(html, { headers: { 'content-type': 'text/html' } }) })
  app = server.url.toString()
  chrome = await startChrome(process.env.CHROME!)
}, 120_000)
afterAll(() => { chrome?.stop(); server?.stop(true); sb?.stop() })

async function load() {
  const p = await chrome.page()
  await p.go(app)
  await p.until(p.button('Continue with 3 Safes'), 'the local Safe on all three chains')
  return p
}
const click = (p: Page, selector: string) => p.js(`document.querySelector(${JSON.stringify(selector)}).click()`)
const keys = async (p: Page, key: string, code: number) => {
  for (const type of ['keyDown', 'keyUp']) await p.cdp('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: code })
}
const resize = (p: Page, width: number) => p.cdp('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: false })

// Measure text lines, not just their containers. The middle choice is a link or a button depending on the screen.
const measureChoices = `
  await document.fonts.ready
  const issues = []
  const same = (a, b) => Math.abs(a - b) <= 1
  const cx = r => r.left + r.width / 2
  const rows = [...document.querySelectorAll('.choices .segs')].map(group => [...group.children])
  if (rows.length !== 2 || rows.some(r => r.length !== 3)) return ['missing choices']
  const grids = rows.map(row => row.map(el => {
    const cell = el.getBoundingClientRect(), icon = el.querySelector('svg').getBoundingClientRect()
    const text = el.querySelector('.choice-text')
    const range = document.createRange()
    range.selectNodeContents(text)
    const lines = [...range.getClientRects()].filter(r => r.width > 1)
    if (el.scrollWidth > el.clientWidth + 1) issues.push(el.innerText + ' overflows')
    if (getComputedStyle(el).display === 'grid') {
      if (!same(cx(cell), cx(icon))) issues.push(el.innerText + ' icon is off center')
      for (const top of new Set(lines.map(l => l.top))) {
        const parts = lines.filter(l => l.top === top)
        const center = (Math.min(...parts.map(l => l.left)) + Math.max(...parts.map(l => l.right))) / 2
        if (!same(cx(cell), center)) issues.push(el.innerText + ' line is off center')
      }
    } else if (!same(cx(cell), (icon.left + text.getBoundingClientRect().right) / 2)) issues.push(el.innerText + ' content is off center')
    return { x: cell.left, w: cell.width, h: cell.height, iconY: icon.top - cell.top,
      first: Math.min(...lines.map(l => l.top)) - cell.top, last: Math.max(...lines.map(l => l.bottom)) - cell.top }
  }))
  grids.forEach(row => row.forEach((cell, i) => {
    if (!same(cell.x, grids[0][i].x)) issues.push('misaligned columns')
    for (const k of ['w','h','iconY','first','last']) if (!same(cell[k], grids[0][0][k])) issues.push(k + ' differs in column ' + i)
  }))
  if (document.documentElement.scrollWidth > innerWidth) issues.push('page overflows')
  return issues
`

ui('Action aligns all six icons and text lines at narrow, wide and breakpoint widths', async () => {
  const p = await load()
  await p.click('Continue with 3 Safes')
  for (const width of [320, 375, 390, 480, 560, 561, 660, 661, 720, 721, 810, 811, 1024, 1440]) {
    await resize(p, width)
    expect({ width, issues: await p.js(measureChoices) }).toEqual({ width, issues: [] })
  }
  await resize(p, 390)
  await click(p, '.choices a')
  await p.until("document.querySelector('.p-safes')", 'the proposer editor')
  expect(await p.js(measureChoices)).toEqual([])
}, 30_000)

ui('Discovery distinguishes a threshold-only change, supports bulk selection and guards incomplete owner edits', async () => {
  const p = await load()
  expect(await p.js("return [...document.querySelectorAll('.network.drift')].map(b => b.dataset.tip)")).toEqual([expect.stringContaining('different threshold')])
  await click(p, '.comparison summary')
  expect((await p.text()).replace(/\s+/g, ' ')).toContain('Threshold 1 instead of 2')
  await p.click('Clear all')
  expect(await p.js("return document.querySelector('.footer .primary').disabled")).toBe(true)
  await p.click('Select all')
  await p.click('Continue with 3 Safes')
  const initial = await p.js("return JSON.parse(localStorage.getItem('safesync:draft')).owners")
  await p.js("const select = document.querySelector('.reference-select select'); select.selectedIndex = 2; select.dispatchEvent(new Event('change'))")
  expect(await p.js("return document.querySelector('select[aria-label=Threshold]').value")).toBe('1')
  await click(p, '.undo-reference button')
  expect(await p.js("return JSON.parse(localStorage.getItem('safesync:draft')).owners")).toEqual(initial)
  await click(p, '[data-swap="0"]')
  expect(await p.js('return document.activeElement.dataset.owner')).toBe('0')
  await p.click('Review 3 Safes')
  expect(await p.text()).toContain('Enter an address or undo')
  expect(await p.js("return document.activeElement.getAttribute('aria-invalid')")).toBe('true')
  await p.type('[data-owner="0"]', ACCOUNTS[1].address)
  expect(await p.text()).toContain('Already in the owner list.')
  await keys(p, 'Escape', 27)
  expect(await p.js('return document.activeElement.dataset.swap')).toBe('0')
}, 30_000)
