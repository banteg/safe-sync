# Safe Sync

> Prepare calls, owner changes and proposer requests for a human to review at https://safe-sync.wavey.info/ without installing anything or connecting a wallet.

Ask which Safe, chains, addresses and amounts to use if any are unclear. Use full addresses. The examples below use fictitious addresses. Replace them with the person's values.

## Contract calls and transfers

Return Transaction Builder JSON in a code block or file. Tell the person to select the destination Safes and chains, choose **Build transaction**, paste into **Payload**, then choose **Review**. Each selected Safe repeats every call in order. A JSON `chainId` does not select or restrict the destinations.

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

## Owners

Describe the requested changes in plain language, including which owners and threshold to keep. The person selects the Safes and uses **Manage owners**. This sets one complete roster and threshold across the selection. If the rosters differ and the request is only a swap, handle each different roster separately to preserve unrelated owners.

## Handoff

Summarize what you prepared, the full Safe address on each chain, recipients, amounts and changes. Say that the request still needs Safe Sync's live checks and that nothing has been submitted. Never claim you simulated it. The person reviews the exact calls, nonces and simulation results before sharing a signing link.

Tools are optional. If available, you can read current owners via the Safe API or RPC, check calldata with cast or viem, or open the request to read the page. Respect the person's privacy choices. Safe Sync performs its own checks. Never include credentials or signatures in the request.
