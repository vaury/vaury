# VAURY

A sealed ETH treasury for AI agents on Robinhood Chain.

You own the treasury. Your agent gets an allowance with hard limits, and the contract refuses anything outside them. Moving money out as the owner needs two signatures: your normal wallet (ECDSA) and a post-quantum key (ML-DSA-44, FIPS 204) that the contract verifies on chain.

Live: https://vaury.xyz · X: https://x.com/vaury_xyz

## What it does

- **Treasury+**: one ETH treasury per owner, created through a factory.
- **Owner actions** (withdraw, set allowance, set guardian, unfreeze) need an EIP-712 wallet signature and an ML-DSA-44 signature over the same message. A stolen wallet key alone cannot move funds.
- **Agent allowances**: per-transaction cap, per-period cap, lifetime cap, expiry, and 1 to 8 allowed recipients. Agents sign with a normal wallet only and can never exceed their limits.
- **Freeze**: the owner or a guardian can freeze the treasury at once. Revoking an allowance is permanent.
- **Guard**: checks an agent payment before it is sent (simulation plus policy) and explains in plain words why it would pass or fail.
- **Sentinel**: watches every treasury event, records incidents, and offers an emergency stop.
- **Radar**: public index of treasuries and events.
- **MCP**: agents connect over JSON-RPC at `/mcp` with a scoped API key.

## Contracts (Robinhood Chain, 4663)

| Contract | Address |
| --- | --- |
| Treasury+ factory | `0x9e0f431a3fbafe0d09470c8fc3b5360f10ed2f11` |
| ML-DSA-44 verifier | `0x24D4bCd682dc47b081Cfe49281B7E6E6b5A53FD7` |
| Key registry | `0x6985bF95a702CDc20e4D0C56cafA55d6B907D557` |
| Verifier helper | `0x5d1320aC816ca838a3326cF2F2e3ABcd3a31c8Ad` |

ETH cap per treasury: 0.001 ETH. See `deployments/4663.json`.

## Repository

- `contracts/`: Solidity (Foundry). Treasury+, factory, key registry, and the Fireblocks MLDSA44Verifier.
- `crypto/`: TypeScript ML-DSA-44 keys, signatures, EIP-712 auth payloads, and the encrypted key backup (Argon2id + AES-GCM). Tested against NIST ACVP vectors.
- `server/`: gateway (Fastify + SQLite): wallet sign-in, Radar, Guard, Sentinel, API keys, MCP, paper trading.
- `app/`: web app (Vite + React + viem). The post-quantum key is created and kept in your browser, never sent to the server.

## Run locally

Needs Node 22+, pnpm and Foundry.

```sh
git clone --recurse-submodules https://github.com/vaury/vaury && cd vaury

# 1. local chain
anvil --hardfork osaka --gas-limit 300000000 --code-size-limit 100000 --port 8546

# 2. contracts
cd contracts && forge build && forge test
cd ../server && npm install && npm run deploy:local

# 3. gateway and app
npm start                              # in server/
cd ../app && npm install && npx vite   # in app/
```

Tests: `forge test` in `contracts/`, `pnpm test` in `crypto/`, and `npm run e2e` in `server/` for the full lifecycle on the local chain.

## Credits

Treasury+ contracts and the crypto library are forked from QYRON (MIT). The on-chain ML-DSA-44 verifier is by Fireblocks (MIT). Their original licenses are kept in `contracts/` and `crypto/`.

## License

MIT
