import { expect, test } from 'bun:test'
import { encodeFunctionData, parseAbi, type Address } from 'viem'
import { buildCalls, linesFromTxBuilder, parseActions, parseProposersPath } from '../src/safe'

const guide = await Bun.file(new URL('../docs/agents.md', import.meta.url)).text()
const safe: Address = '0x1111111111111111111111111111111111111111'
const a: Address = '0x2222222222222222222222222222222222222222'
const b: Address = '0x3333333333333333333333333333333333333333'
const state = { version: '1.4.1', nonce: 0, owners: [a], threshold: 1 }
const limit = encodeFunctionData({ abi: parseAbi(['function setLimit(uint256)']), args: [25n] })

test('the published guide is the complete source, served without any runtime conversion', async () => {
  expect(await Bun.file(new URL('../dist/llms.txt', import.meta.url)).text()).toBe(guide)
})

test('every example in the guide produces its stated targets and calls', () => {
  const examples = [...guide.matchAll(/^```(\w*)\n([\s\S]*?)\n```$/gm)]
  expect(examples).toHaveLength(2)
  for (const [, kind, text] of examples) {
    if (kind === 'json') {
      const parsed = parseActions(linesFromTxBuilder(JSON.parse(text)))
      expect(parsed.errors).toEqual([])
      expect(buildCalls(parsed.actions, safe, state, {}).calls).toEqual([
        { to: a, value: 1000n, data: '0x' }, { to: b, value: 0n, data: limit },
      ])
    } else {
      const url = new URL(text)
      expect(url.origin + url.pathname + url.search).toBe('https://safe-sync.wavey.info/')
      expect(parseProposersPath(url.hash.slice(1))).toEqual({
        targets: [{ chainId: 1, safe }, { chainId: 8453, safe }],
        changes: { add: [{ delegate: a, label: 'Keeper bot' }], remove: [b] }, errors: [],
      })
    }
  }
})
