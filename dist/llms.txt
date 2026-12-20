# Safe Sync

For “propose a transaction”, return a clickable **Review in Safe Sync** link to a private, unsigned draft. Leave the wallet disconnected. Name the chain and Safe, summarize the transfer or changes, and say that nothing was submitted. Stop there unless asked for live checks, a fixed signing link or submission. Drafts need no checkout or browser.

1. Use the Safe’s full 0x address. Resolve an ENS name if given and establish the chain separately. Use trusted sources for missing inputs and ask only about unresolved details.
2. Write `chainId:0xSafe` followed by one action per line. Replace the fictitious addresses in the examples. End with `signing link` for **Private via URL** unless another method is requested.
3. Start with `https://safe-sync.wavey.info/#draft/`. Join lines with `/`. Within each line encode spaces as `%20`, literal slashes as `%2F`, percent signs as `%25` and hashes as `%23`. A private draft ends in `/signing%20link`. Include the plain text as a fallback.

## Transfer an ERC-20 token

Use `0xToken transfer(address,uint256) 0xRecipient AMOUNT`. For “to itself”, use `self` as the recipient. Safe Sync substitutes each target Safe’s address. Verify the token contract and decimals on the selected chain. Use exact integer base units and omit `value=`.

This Ethereum Safe sends itself one token with 18 decimals.

```text
1:0x1111111111111111111111111111111111111111
0x3333333333333333333333333333333333333333 transfer(address,uint256) self 1000000000000000000
signing link
```

```text
https://safe-sync.wavey.info/#draft/1:0x1111111111111111111111111111111111111111/0x3333333333333333333333333333333333333333%20transfer%28address,uint256%29%20self%201000000000000000000/signing%20link
```

## Review and submission

Opening a draft or pasting it into **Safe address** or **Payload** replaces the working draft and opens **Action**. The person checks the targets, calls and signing method, then chooses **Review**. They check the RPC for each chain, use the pencil to edit it if needed and choose **Simulate** to share the transaction data with those RPCs. Safe Sync checks the hash against the Safe and attempts simulation. **Copy signing link** shares the unsigned batch without a wallet.

Private links use the on-chain nonce and skip the Safe service, including its queue. Never query the service for a private draft. Anyone with the link can read it unless the reviewer chooses **Require code** for the signing link. Keep credentials and signatures out of drafts. Report only checks you performed and flag failures. Keep every requested target unless the person agrees to remove it.

## More drafts

- For multiple targets, write one line per Safe with comma-separated chain IDs before the colon. Common IDs include Ethereum 1, Optimism 10, Gnosis 100, Polygon 137, Base 8453 and Arbitrum One 42161. Short names such as `eth` and `base` also work.
- Every target runs every action in order. Use separate drafts for different actions on different chains. List each chain and Safe pair once. For long drafts, plain text alone is fine.
- For Safe API, replace the last line with `signing service`. Queue submission requires an owner or authorized proposer signature. For paid on-chain approvals, use `signing onchain`. Include exactly one signing line so older versions apply the same method.

### Swap one owner

Replace the first owner address with the second on Ethereum and Optimism. This keeps each Safe's other owners and threshold. A completed swap is skipped on that chain.

```text
1,10:0x1111111111111111111111111111111111111111
swap 0x2222222222222222222222222222222222222222 0x3333333333333333333333333333333333333333
signing link
```

```text
https://safe-sync.wavey.info/#draft/1,10:0x1111111111111111111111111111111111111111/swap%200x2222222222222222222222222222222222222222%200x3333333333333333333333333333333333333333/signing%20link
```

Other owner actions are `add 0xOwner`, `remove 0xOwner` and `threshold N`. Removing an owner lowers the threshold if it exceeds the remaining owner count. Confirm that change first. **Manage owners** sets one complete roster and threshold across the selection.

### Call a contract

Call `setLimit(uint256)` with 25 on Base. Write the destination contract, the function with its exact argument types, then the arguments separated by spaces. Safe Sync encodes the call. If given exact bytes, use `0xTo 0xCalldata` instead. Never guess the ABI or bytes.

```text
8453:0x1111111111111111111111111111111111111111
0x3333333333333333333333333333333333333333 setLimit(uint256) 25
signing link
```

```text
https://safe-sync.wavey.info/#draft/8453:0x1111111111111111111111111111111111111111/0x3333333333333333333333333333333333333333%20setLimit(uint256)%2025/signing%20link
```

### Send native currency

Send 1000 wei on Ethereum. `value=` is the native amount in wei.

```text
1:0x1111111111111111111111111111111111111111
0x2222222222222222222222222222222222222222 value=1000
signing link
```

```text
https://safe-sync.wavey.info/#draft/1:0x1111111111111111111111111111111111111111/0x2222222222222222222222222222222222222222%20value=1000/signing%20link
```

## Transaction Builder JSON

For a Builder batch, return JSON in a code block or file. Tell the person to select the destination Safes and chains, choose **Build transaction**, paste into **Payload**, then choose **Review**. Each selected Safe repeats every call in order. A JSON `chainId` does not select or restrict the destinations.

This example sends 1000 wei of the native currency, then calls `setLimit(uint256)` with 25 on another contract.

```json
{
  "transactions": [
    {
      "to": "0x2222222222222222222222222222222222222222",
      "value": "1000",
      "data": "0x"
    },
    {
      "to": "0x3333333333333333333333333333333333333333",
      "value": "0",
      "contractMethod": {
        "name": "setLimit",
        "inputs": [{"name": "limit", "type": "uint256"}]
      },
      "contractInputsValues": {"limit": "25"}
    }
  ]
}
```

- Write native `value` in wei as a decimal string. Use exact base units for token amounts in arguments.
- Give exact hex `data` if known, or supply `contractMethod` and `contractInputsValues` keyed by input name. Safe Sync encodes the call. Never guess the types or bytes. Use ordinary calls only.
- Omit `meta.createdFromSafeAddress` to keep the original targets and bytes. When present, Safe Sync substitutes the destination Safe for that address in targets and calldata, and rebuilds recognized owner changes for each Safe.

## Manage who can propose

Use `#proposers/` only to change proposer permissions. Use `#draft/` to propose a transaction.

Give the person a full link. This one adds a proposer labeled Keeper bot and removes another on Ethereum and Base.

```text
https://safe-sync.wavey.info/#proposers/eth,base:0x1111111111111111111111111111111111111111/+0x2222222222222222222222222222222222222222:Keeper%20bot/-0x3333333333333333333333333333333333333333
```

Use comma-separated chain IDs or short names before the Safe address. Repeat the target segment for other Safes. Prefix additions with `+` and removals with `-`. Use a simple label or percent-encode it. An owner approves changes through the Safe API. Proposer signatures do not count toward the signing threshold.
