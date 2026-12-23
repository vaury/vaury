# qyron-contracts

Solidity contracts behind **QYRON — The Sealed Layer for AI Agents** on Robinhood Chain (chain ID 4663).

> **Experimental. Unaudited. Not independently reviewed.** These contracts hold real ETH on mainnet under small immutable caps. Use only amounts you can afford to lose. Nothing here is "quantum-proof".

## What is here

| Path | Contents |
|---|---|
| `src/v2/` | **Treasury+** (live, ETH only): `QuantumTreasuryPlus`, `QuantumTreasuryPlusFactory`, `QyronTreasuryAuth`, and `QuantumTreasuryPlusRestrictedFactory` (deployed for restricted acceptance testing only) |
| `src/` | **V1 Quantum Vault**: `QuantumVault`, `QuantumVaultFactory` (restricted), `QuantumVaultPublicFactory` (capped), `QyronWithdrawalAuth`, `QyronKeyRegistry` |
| `src/vendor/fireblocks-mldsa/` | Vendored Fireblocks `MLDSA44Verifier` @ `cca262b` (MIT, **unaudited upstream**), byte-identical; see `PROVENANCE.md` |
| `helpers/` | Upstream Keccak helper bytecode (`f1600_170.hex`) |
| `script/` | Foundry deployment scripts with built-in safety gates. Comments refer to QYRON's internal release records, which are not published |
| `test/` | Unit, fuzz, invariant, gas and mainnet-fork tests. The fixtures are deterministic test vectors from [`qyron-crypto`](../qyron-crypto) |
| `abi/` | ABIs of the deployed and public contracts |
| `deployments/4663.json` | Mainnet addresses, code hashes and source-verification status |

## Treasury+ authority model

| Action | Who | Authorization |
|---|---|---|
| `withdraw`, `setAllowance`, `setGuardian`, `addAsset`, `unfreeze` | owner | **ECDSA (EIP-712) + ML-DSA-44**, both bound to chain, treasury, operation, parameters, nonce and deadline; ML-DSA-44 is verified on-chain |
| `depositETH`, `revokeAllowance`, `freeze` | owner transaction | `msg.sender == owner`. Revoke and freeze can only reduce authority |
| `freeze` | guardian transaction | can only freeze |
| `agentSpend` | agent transaction | ECDSA only, inside a dual-signed allowance: per-transaction cap, period cap, lifetime cap, expiry, 1–8 allow-listed recipients |

There is no admin, upgrade, `delegatecall`, `selfdestruct`, token approval, arbitrary-call or recovery path. On chain 4663 the factory is ETH-only (`maxTokenCap = 0`), with an immutable **0.001 ETH normal-deposit balance cap** per Treasury. The cap is not a loss cap: ETH can be force-sent above it, and it does not limit what a compromised or rewriting wallet can move from the owner's own account.

## Mainnet deployments (chain 4663)

| Contract | Address | Source verification |
|---|---|---|
| QuantumTreasuryPlusFactory (public) | `0x687bcE08D66BF18Ad3D5C288995e4DA1df9b1FF1` | Sourcify creation + runtime **exact match** (match ID 62278777); Blockscout display not confirmed |
| QuantumTreasuryPlusRestrictedFactory (acceptance only; one immutable test owner) | `0x121787317304bEc2E4Bd8474B660769D04589383` | Sourcify creation + runtime **exact match** (match ID 62243810); Blockscout display not confirmed |
| MLDSA44Verifier | `0x24D4bCd682dc47b081Cfe49281B7E6E6b5A53FD7` | Blockscout exact match, operator-reported |
| QyronKeyRegistry | `0x6985bF95a702CDc20e4D0C56cafA55d6B907D557` | Blockscout exact match, operator-reported |
| Keccak helper | `0x5d1320aC816ca838a3326cF2F2e3ABcd3a31c8Ad` | code hash pinned by the verifier |
| QuantumVaultFactory (V1, restricted) | `0x08F5D05C0bf4CE0939564e5AA35c8b827fF514c4` | Blockscout exact match, operator-reported |
| QuantumVaultPublicFactory (V1, 0.001 ETH cap) | `0x9BB63728f90c486F52a82E83fb19A0390F896D53` | Blockscout exact match, operator-reported |

- Code hashes and deployment data are in `deployments/4663.json`.
- "Operator-reported" means the result was recorded from the explorer UI and was not re-checked for this export.
- Treasuries created by the factory are not separately verified.
- The sources in this repository are byte-identical to the standard-JSON inputs recorded for verification of both Treasury+ factories, the V1 factory and the V1 public factory.
- On 2026-12-23, every pinned code hash was re-checked against on-chain code.

You can check any deployment yourself:

```sh
cast code 0x687bcE08D66BF18Ad3D5C288995e4DA1df9b1FF1 --rpc-url https://rpc.mainnet.chain.robinhood.com | cast keccak
# expect 0x15639b470103cab3c6416a16ac88d75a81eac58d7effe2574d84ea231771dd0b
```

## Build and test

Requirements: Foundry ≥ 1.10.

```sh
git submodule update --init   # forge-std v1.17.0 @ f3dae6e6
forge build
forge test                    # 158 pass; 2 mainnet-fork tests skip without QYRON_FORK_RPC
QYRON_FORK_RPC=https://rpc.mainnet.chain.robinhood.com forge test --match-contract TreasuryMainnetFork
```

Compiler settings (`foundry.toml`): solc 0.8.30, EVM `osaka`, `via_ir`, optimizer 10,000 runs. Robinhood Chain (ArbOS) executes Osaka opcodes, including `CLZ`.

The deployment scripts refuse to broadcast on chain 4663 unless several explicit environment gates are set. They never read private keys from files; pass a signer through Foundry's `--account`, `--ledger` or similar flags.

## Security

- Nothing here has been audited.
- The upstream verifier is unaudited, and its Keccak helper core bytecode is not reproducible from source (an upstream disclosure); its code hash is pinned.
- Report vulnerabilities privately; see [SECURITY.md](https://github.com/Qyron-Post-Quantum/.github/blob/main/SECURITY.md).
- Never include real private keys in a report.

## License

MIT (see `LICENSE` and the SPDX headers). The vendored Fireblocks verifier keeps its own MIT license (`src/vendor/fireblocks-mldsa/LICENSE`, © 2026 Fireblocks Ltd.). forge-std is MIT / Apache-2.0.
