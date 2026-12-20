import { expect, test } from 'bun:test'
import { encodeFunctionData, parseAbi, type Address } from 'viem'
import { buildCalls, linesFromTxBuilder, parseActions, parseDraft, parseDraftPath, parseProposersPath, SAFE_ABI, SENTINEL } from '../src/safe'

const guide = await Bun.file(new URL('../docs/agents.md', import.meta.url)).text()
const safe: Address = '0x1111111111111111111111111111111111111111'
const a: Address = '0x2222222222222222222222222222222222222222'
const b: Address = '0x3333333333333333333333333333333333333333'
const other: Address = '0x4444444444444444444444444444444444444444'
const state = { version: '1.4.1', nonce: 0, owners: [a, other], threshold: 2 }
const limit = encodeFunctionData({ abi: parseAbi(['function setLimit(uint256)']), args: [25n] })
const swap = encodeFunctionData({ abi: SAFE_ABI, functionName: 'swapOwner', args: [SENTINEL, a, b] })
const transfer = { to: a, value: 1000n, data: '0x' } as const
const call = { to: b, value: 0n, data: limit }

test('the published guide is the complete source, served without any runtime conversion', async () => {
  expect(await Bun.file(new URL('../dist/llms.txt', import.meta.url)).text()).toBe(guide)
})

test('every text and link example in the guide produces the stated targets and exact calls', () => {
  const examples = [...guide.matchAll(/^```(\w*)\n([\s\S]*?)\n```$/gm)]
  expect(examples).toHaveLength(8)
  const fragment = (text: string) => {
    const url = new URL(text)
    expect(url.origin + url.pathname + url.search).toBe('https://safe-sync.wavey.info/')
    expect(url.href).toBe(text)
    return url.hash.slice(1)
  }
  const drafts = [
    { ids: [1, 10], call: { to: safe, value: 0n, data: swap } },
    { ids: [8453], call }, { ids: [1], call: transfer },
  ]
  for (const [i, example] of drafts.entries()) {
    const text = parseDraft(examples[i * 2][2])
    expect(parseDraftPath(fragment(examples[i * 2 + 1][2]))).toEqual(text)
    expect(text.errors).toEqual([])
    expect(text.targets).toEqual(example.ids.map(chainId => ({ chainId, safe })))
    expect(text.signing).toBe('service')
    const result = buildCalls(parseActions(text.lines).actions, safe, state, {})
    expect(result.calls).toEqual([example.call])
    expect(result.owners).toEqual(i === 0 ? [b, other] : state.owners)
    expect(result.threshold).toBe(2)
  }
  const parsed = parseActions(linesFromTxBuilder(JSON.parse(examples[6][2])))
  expect(parsed.errors).toEqual([])
  expect(buildCalls(parsed.actions, safe, state, {}).calls).toEqual([transfer, call])
  expect(parseProposersPath(fragment(examples[7][2]))).toEqual({
    targets: [{ chainId: 1, safe }, { chainId: 8453, safe }],
    changes: { add: [{ delegate: a, label: 'Keeper bot' }], remove: [b] }, errors: [],
  })
})

test('drafts bind each Safe to its own chains, preserve order and reuse the action language', () => {
  const lines = [`swap ${a} ${b}`, 'add someone.eth', `remove ${other}`, 'threshold 1', `${b} transfer(address,uint256) self 9007199254740993`, 'self 0xabcd{self}']
  for (const signing of ['link', 'service', 'onchain'] as const) {
    const text = [`eth,10:${safe}`, `base:${other}`, '', ...lines, `signing ${signing}`, ''].join('\r\n')
    expect(parseDraft(text)).toEqual({
      targets: [{ chainId: 1, safe }, { chainId: 10, safe }, { chainId: 8453, safe: other }],
      signing, lines: lines.join('\n'), errors: [],
    })
  }
  const encoded = `draft/eth:${safe}/${b}%20setName(string)%20%22one%2Ftwo%2520three%23four%22`
  const decoded = parseDraftPath(encoded)
  expect(decoded).toEqual(parseDraft(`eth:${safe}\n${b} setName(string) "one/two%20three#four"`))
  const named = buildCalls(parseActions(decoded.lines).actions, safe, state, {})
  expect(named.calls[0].data).toBe(encodeFunctionData({ abi: parseAbi(['function setName(string)']), args: ['one/two%20three#four'] }))
  const done = buildCalls(parseActions(lines[0]).actions, safe, { ...state, owners: [other, b] }, {})
  expect(done.calls).toEqual([])
  expect(done.notes[0]).toContain('already done')
})

test('bad draft lines, even after valid lines, cannot silently shorten the request', () => {
  const valid = `1:${safe}\n${a} value=1000`
  for (const [line, message] of [
    [`1,unknown:${other}`, 'Unknown chain "unknown"'], [`eth:${safe}`, 'Duplicate target'],
    [`10,10:${other}`, 'Duplicate target'], ['1:0x123', '1:0x123'], ['signing local', 'signing local'],
    ['signing link\nsigning onchain', 'Duplicate signing'], ['delete someone', '"delete someone"'],
    ['add 0xabc', '"add 0xabc"'], ['threshold 0', '"threshold 0"'], [`${a} value=`, 'wei'],
    [`${a} value=-1`, 'wei'], [`${a} value=${1n << 256n}`, 'wei'], [`${b} 0x123`, 'hex bytes'],
  ]) expect(parseDraft(`${valid}\n${line}`).errors.join(' ')).toContain(message)
  expect(parseDraft(`1:${safe}\nsigning link`).errors).toHaveLength(1)
  expect(parseDraft('threshold 2').errors).toHaveLength(1)
  for (const end of ['%ZZ', 'add%20foo.eth%0Athreshold%201', 'x'.repeat(65_536)]) {
    expect(parseDraftPath(`draft/eth:${safe}/${end}`).errors[0]).toContain('Invalid draft link')
  }
})
