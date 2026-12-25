# VAURY

A sealed ETH treasury for AI agents on Ink.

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

## Contracts (Ink, 57073)

| Contract | Address |
| --- | --- |
| Treasury+ factory | `0x6Cb9f7e30E37BE72c9B510cF5e98390090d75645` |
| ML-DSA-44 verifier | `0xa48A87fdb22361563e7eDa1d7F12214bFD869AA1` |
| Key registry | `0xD8f565925e52Fc841625cFd8554C0668c4d99166` |
| Verifier helper | `0x9E0F431A3FbAfe0D09470C8fc3b5360f10ED2F11` |

ETH cap per treasury: 0.001 ETH. See `deployments/57073.json`. Explorer: https://explorer.inkonchain.com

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
