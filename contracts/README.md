# vaury-contracts

Solidity contracts behind **VAURY**, an ETH treasury for AI agents on **Ink** (chain ID 57073). Forked from the MIT-licensed QYRON contracts; the ML-DSA-44 verifier is the vendored Fireblocks `MLDSA44Verifier`.

> **Experimental. Unaudited. Not independently reviewed.** These contracts hold real ETH on mainnet under small immutable caps. Use only amounts you can afford to lose. Nothing here is "quantum-proof".

## What is here

| Path | Contents |
|---|---|
| `src/v2/` | **Treasury+** (live, ETH only): `QuantumTreasuryPlus`, `QuantumTreasuryPlusFactory`, `QyronTreasuryAuth` |
| `src/` | V1 Quantum Vault contracts from upstream and `QyronKeyRegistry` (used by Treasury+) |
| `src/vendor/fireblocks-mldsa/` | Vendored Fireblocks `MLDSA44Verifier` @ `cca262b` (MIT, **unaudited upstream**), byte-identical; see `PROVENANCE.md` |
| `helpers/` | Upstream Keccak helper bytecode (`f1600_170.hex`) |
| `script/DeployInk.s.sol` | Deploys helper, verifier, registry and the Treasury+ factory on Ink in one run (the only deploy script) |
| `test/` | Unit, fuzz, invariant, gas and fork tests |

## Treasury+ authority model

| Action | Who | Authorization |
|---|---|---|
| `withdraw`, `setAllowance`, `setGuardian`, `addAsset`, `unfreeze` | owner | **ECDSA (EIP-712) + ML-DSA-44**, both bound to chain, treasury, operation, parameters, nonce and deadline; ML-DSA-44 is verified on-chain |
| `depositETH`, `revokeAllowance`, `freeze` | owner transaction | `msg.sender == owner`. Revoke and freeze can only reduce authority |
| `freeze` | guardian transaction | can only freeze |
| `agentSpend` | agent transaction | ECDSA only, inside a dual-signed allowance: per-transaction cap, period cap, lifetime cap, expiry, 1–8 allow-listed recipients |

There is no admin, upgrade, `delegatecall`, `selfdestruct`, token approval, arbitrary-call or recovery path. On Ink the factory is ETH-only (`maxTokenCap = 0`), with an immutable **0.001 ETH normal-deposit balance cap** per Treasury. The cap is not a loss cap: ETH can be force-sent above it, and it does not limit what a compromised or rewriting wallet can move from the owner's own account.

## Mainnet deployments (Ink, chain 57073)

| Contract | Address |
|---|---|
| QuantumTreasuryPlusFactory | `0x6Cb9f7e30E37BE72c9B510cF5e98390090d75645` |
| MLDSA44Verifier | `0xa48A87fdb22361563e7eDa1d7F12214bFD869AA1` |
| QyronKeyRegistry | `0xD8f565925e52Fc841625cFd8554C0668c4d99166` |
| Keccak helper | `0x9E0F431A3FbAfe0D09470C8fc3b5360f10ED2F11` |

- Deployed at block 64706171; data in `../deployments/57073.json`. Explorer: https://explorer.inkonchain.com
- The factory pins the verifier and registry by address and code hash, caps each treasury at 0.001 ETH and is ETH only (`maxTokenCap = 0`).
- On Ink the factory refuses any other verifier or registry. Its source also keeps one upstream branch for chain 4663 from the original QYRON code; VAURY does not use it, and the source is left exactly as deployed so it can be verified.

Check the factory yourself:

```sh
cast call 0x6Cb9f7e30E37BE72c9B510cF5e98390090d75645 "verifier()(address)" --rpc-url https://rpc-gel.inkonchain.com
cast call 0x6Cb9f7e30E37BE72c9B510cF5e98390090d75645 "ethCap()(uint256)" --rpc-url https://rpc-gel.inkonchain.com
```

## Build and test

Requirements: Foundry >= 1.10.

```sh
git submodule update --init
forge build
forge test                    # 133 pass
```

Compiler settings (`foundry.toml`): solc 0.8.30, EVM `osaka`, `via_ir`, optimizer 10,000 runs. Ink executes Osaka opcodes, including `CLZ` (checked with `eth_call`).

## Security

- Nothing here has been audited.
- The upstream verifier is unaudited, and its Keccak helper core bytecode is not reproducible from source (an upstream disclosure); its code hash is pinned.
- Report vulnerabilities privately; open a private security advisory on github.com/vaury/vaury.
- Never include real private keys in a report.

## License

MIT (see `LICENSE` and the SPDX headers). The vendored Fireblocks verifier keeps its own MIT license (`src/vendor/fireblocks-mldsa/LICENSE`, © 2026 Fireblocks Ltd.). forge-std is MIT / Apache-2.0.
