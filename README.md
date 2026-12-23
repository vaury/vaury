# project9

Own copy of the QYRON engine on Robinhood Chain: Treasury+ (ETH treasury with ECDSA + ML-DSA-44 owner authorization and bounded AI-agent allowances), plus our own gateway and web app.

- `contracts/` fork of Qyron-Post-Quantum/qyron-contracts (MIT), incl. the vendored Fireblocks MLDSA44Verifier (MIT). `forge test`: 158 pass.
- `crypto/` fork of Qyron-Post-Quantum/qyron-crypto (MIT). 198 tests pass (incl. NIST ACVP vectors).
- `server/` gateway (ours): wallet sign-in, Radar indexer, Guard, Sentinel + emergency stop, scoped API keys, MCP, paper trading.
- `app/` web app (ours): create treasury, encrypted PQ key backup, deposit, allowances, agent spend, freeze/unfreeze, guardian, withdraw, and pages for Guard, Sentinel, Radar, MCP, paper trading, security.

## Run locally

```sh
# 1. chain (Foundry at C:\Users\amrul\tools\foundry)
anvil --hardfork osaka --gas-limit 300000000 --code-size-limit 100000 --port 8546
# 2. contracts
cd contracts && forge build && cd ../server && npm run deploy:local
# 3. gateway (port 8590) and app (port 3009)
npm start            # in server/
npx vite --port 3009 # in app/
```

Tests: `npm run e2e` (21 lifecycle checks), `npx tsx scripts/e2e-gateway.ts` (35 gateway checks), `app/scripts/ui-test.cjs` (browser flow with a test wallet on anvil).

The original MIT licenses are kept in `contracts/` and `crypto/`.
