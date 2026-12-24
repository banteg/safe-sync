# Signing rooms

Run from the repository root with Bun and Wrangler 4 (tested with 4.151.3).

```sh
bun install --frozen-lockfile
bun run build
wrangler dev --local --port 8797
```

Open the local Worker URL. Select **Private via URL** and leave **Require code** off.
**Create room** on Review uploads the fixed batch and the current owner list for each Safe.
**Copy room link** shares one URL. Signers can use the same URL throughout the round.

In another terminal, run the Worker tests and the Chrome test with Anvil installed.

```sh
ROOMS_PORT=8797 bun test test/rooms.test.ts
ROOMS_PORT=8797 CHROME="/path/to/chrome" bun test test/browser.test.ts -t 'signing room:'
wrangler deploy --dry-run
```

For a separate room host, deploy the Worker and its static assets together with `wrangler deploy`.
The Worker adds a meta tag to enable rooms only on its own origin. The existing Vercel deployment
continues to serve the committed static app. Keep the same hostname and Durable Object namespace
for the lifetime of outstanding links. Review both rate limit namespace IDs before deployment.

## Data and trust

- Each room holds one immutable compressed link batch. Its ID is the first 16 bytes of
  `keccak256(random32 || compressedBatch)` in unpadded base64url. The browser checks it before
  decoding. It pins the batch for someone who already trusts the URL. Anyone can create a new URL.
- The random salt, transactions, owner snapshots and signatures are visible to the host.
  Treat the full URL as a bearer credential. Keep request bodies out of logs. There is no directory.
- The Worker validates each 65-byte signature against the transaction hash and proposer-supplied
  owner snapshot for that row. The snapshot only controls admission. Clients independently check
  ownership, thresholds, hashes and nonces via their RPCs. Recreate the room if new owners need to sign.
- The relay never calls a chain RPC or Safe service. A relay can omit or delay signatures.
  Upload failures stay in the open tab. Retry or save a file before leaving. Manually imported
  signatures stay local. Saving a file exports the current batch and signatures without the room ID.
- Reads and uploads stop seven days after creation. An alarm removes live storage. Expiry cannot
  revoke signatures, erase copies or guarantee removal from provider backups.
- Each creation is limited to 1,200,000 request bytes and 2,000 owner slots across the batch.
  The Worker applies separate per-IP limits for creation and other room requests. Budget for
  public traffic and check account quotas before using a public deployment.
