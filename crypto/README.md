# qyron-crypto

TypeScript post-quantum cryptography engine used by **QYRON — The Sealed Layer for AI Agents**.

> **Experimental. Unaudited.** Built on `@noble/post-quantum` 0.7.1, which is not independently audited. JavaScript cannot guarantee constant-time execution or erasure of secrets. This is a source library; it is not published to npm.

## Features

- **ML-DSA-44 (NIST FIPS 204):** key generation from a 32-byte seed, signing and verification.
- **Authorization encoding:** PQ messages and EIP-712 data for V1 vault withdrawals and Treasury+ operations (`withdraw`, `setAllowance`, `setGuardian`, `addAsset`, `unfreeze`). Each is bound to chain, contract, operation, parameters, nonce and deadline.
- **Encrypted key backup:** Argon2id with AES-256-GCM. Wrong passwords and corrupted backups are rejected.
- **Verifier key blob:** prepares a public key in the format the on-chain `MLDSA44Verifier` uses.

```ts
import { generateKeyPair, encodePqAuthorizationMessage, signMessage, verifySignature, createKeyBackup } from '@qyron/crypto';

const kp = generateKeyPair();                       // kp.seed is the private key: keep it on the device
const msg = encodePqAuthorizationMessage(intent);   // V1 withdrawal intent → PQ message
const sig = signMessage(kp.seed, msg);              // 2,420 bytes, verified on-chain by MLDSA44Verifier
verifySignature(kp.publicKey, msg, sig);            // true
const backup = await createKeyBackup(kp, password); // store it yourself; never upload it
```

Treasury+ operations use the encoders in `src/treasuryAuth.ts`.

## Development

Requirements: Node ≥ 20.19 (22.12+ recommended) and pnpm.

```sh
pnpm install
pnpm vectors      # download the pinned NIST ACVP vectors (checked against SHA256SUMS)
pnpm test         # unit tests + NIST ACVP ML-DSA-44 keyGen / sigGen / sigVer
pnpm typecheck
pnpm bench        # local latency and size benchmarks
```

### Contract fixtures

`pnpm fixtures` regenerates the deterministic Foundry fixtures. It writes them into `../qyron-contracts/test/fixtures/`, so clone both repositories side by side. Regeneration is byte-identical, except for the mainnet-fork fixture (`scripts/gen-treasury-fork-fixtures.ts`), which embeds the current time.

All keys in the fixture generators are public test values derived from small constants. They are never real keys.

## License

MIT (see `LICENSE`). Dependencies: `@noble/post-quantum`, `@noble/hashes` and `viem`, all MIT. The NIST ACVP vectors are downloaded from `usnistgov/ACVP-Server`, not redistributed.
