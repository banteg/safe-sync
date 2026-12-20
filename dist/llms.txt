# Safe Sync

> Prepare calls, owner changes and proposer requests for a human to review at https://safe-sync.wavey.info/ without installing anything or connecting a wallet.

Ask for any missing Safe, chain, address, function signature or amount. Use full 0x addresses and exact base units. The examples use fictitious addresses. Replace them with the person's values.

## Drafts

Return a full draft link and the same draft as plain text. The person opens the link or pastes the whole block into **Safe address** on the first screen or **Payload** under **Build transaction**. This replaces the working draft and opens **Action**. They check the targets, payload and signing method, then choose **Review**. Opening a draft does not sign or submit anything.

- Write one target per line as comma-separated chain IDs followed by a colon and the Safe address. Common IDs include Ethereum 1, Optimism 10, Gnosis 100, Polygon 137, Base 8453 and Arbitrum One 42161. Short names such as `eth` and `base` also work.
- Every target runs every action in order. Use separate drafts for different actions on different chains. List each chain and Safe pair once.
- For a link, start with `https://safe-sync.wavey.info/#draft/` and join the lines with `/`. Encode spaces as `%20`, literal slashes as `%2F`, percent signs as `%25` and hashes as `%23`. Prefer plain text alone for long or complex requests.
- Omit the signing line unless requested. The default `signing service` selects Safe API. `signing link` collects signatures via URL and `signing onchain` uses paid on-chain approvals. Both skip the Safe API queue. Draft links and text are readable by anyone who gets them, even with `signing link`.

### Swap one owner

Replace the first owner address with the second on Ethereum and Optimism. This keeps each Safe's other owners and threshold. A completed swap is skipped on that chain.

```text
1,10:0x1111111111111111111111111111111111111111
swap 0x2222222222222222222222222222222222222222 0x3333333333333333333333333333333333333333
signing service
```

```text
https://safe-sync.wavey.info/#draft/1,10:0x1111111111111111111111111111111111111111/swap%200x2222222222222222222222222222222222222222%200x3333333333333333333333333333333333333333/signing%20service
```

Other owner actions are `add 0xOwner`, `remove 0xOwner` and `threshold N`. Removing an owner lowers the threshold if it exceeds the remaining owner count. Confirm that change first. **Manage owners** sets one complete roster and threshold across the selection.

### Call a contract

Call `setLimit(uint256)` with 25 on Base. Write the destination contract, the function with its exact argument types, then the arguments separated by spaces. Safe Sync encodes the call. If given exact bytes, use `0xTo 0xCalldata` instead. Never guess the ABI or bytes.

```text
8453:0x1111111111111111111111111111111111111111
0x3333333333333333333333333333333333333333 setLimit(uint256) 25
```

```text
https://safe-sync.wavey.info/#draft/8453:0x1111111111111111111111111111111111111111/0x3333333333333333333333333333333333333333%20setLimit(uint256)%2025
```

### Send native currency

Send 1000 wei on Ethereum. `value=` is the native amount in wei. Token transfers use a contract call with the token amount in base units.

```text
1:0x1111111111111111111111111111111111111111
0x2222222222222222222222222222222222222222 value=1000
```

```text
https://safe-sync.wavey.info/#draft/1:0x1111111111111111111111111111111111111111/0x2222222222222222222222222222222222222222%20value=1000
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

## Proposers

Give the person a full link. This one adds a proposer labeled Keeper bot and removes another on Ethereum and Base.

```text
https://safe-sync.wavey.info/#proposers/eth,base:0x1111111111111111111111111111111111111111/+0x2222222222222222222222222222222222222222:Keeper%20bot/-0x3333333333333333333333333333333333333333
```

Use comma-separated chain IDs or short names before the Safe address. Repeat the target segment for other Safes. Prefix additions with `+` and removals with `-`. Use a simple label or percent-encode it. An owner reviews and approves changes through the Safe API. Proposers can propose transactions. They do not count toward the signing threshold.

## Handoff

Summarize what you prepared, the full Safe address on each chain, recipients, amounts and changes. If you only prepared a draft, say that nothing has been checked or submitted. Never claim you simulated it. The person reviews the exact calls, nonces and simulation results before sharing a signing link.

Tools are optional. If available, you can read current owners via the Safe API or RPC, check calldata with cast or viem, or open the request to read the page. Respect the person's privacy choices. Safe Sync checks each destination and attempts simulation during Review. A missing Safe or failed check needs attention. Only exclude a target with the person's agreement. Never include credentials or signatures in the request.
